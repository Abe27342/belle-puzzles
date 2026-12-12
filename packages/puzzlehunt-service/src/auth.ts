import { createHash, timingSafeEqual } from 'node:crypto';
import { HuntCommandError } from '@belle-puzzles/puzzlehunt-model/document';
import type { HuntAuthorizer } from './app.js';
import { LruCache } from './lruCache.js';

export interface DiscordHuntAuthorizerOptions {
	readonly discordClientId: string;
	readonly serviceToken?: string;
	readonly fetch?: typeof globalThis.fetch;
}

function digest(token: string): Buffer {
	return createHash('sha256').update(token).digest();
}

function timedOut(error: unknown, signal: AbortSignal): boolean {
	// Body reads can report AbortError rather than the deadline's TimeoutError.
	if (signal.aborted) return true;
	if (!(error instanceof Error)) return false;
	if (error.name === 'TimeoutError') return true;
	// Node fetch wraps its own connection and response deadlines in a TypeError.
	const cause = error.cause;
	return (
		cause instanceof Error &&
		'code' in cause &&
		[
			'ETIMEDOUT',
			'UND_ERR_CONNECT_TIMEOUT',
			'UND_ERR_HEADERS_TIMEOUT',
			'UND_ERR_BODY_TIMEOUT',
		].includes(String(cause.code))
	);
}

export class DiscordRateLimitError extends Error {
	constructor(readonly retryAfter: string) {
		super('Discord authorization is rate limited. Try again later.');
	}
}

const maxCachedGrants = 4096;

/** People prove guild membership through this application's OAuth; the single trusted bot authenticates locally. */
export function createDiscordHuntAuthorizer(
	options: DiscordHuntAuthorizerOptions
): HuntAuthorizer {
	if (!/^[0-9]{1,20}$/.test(options.discordClientId)) {
		throw new Error('A Discord OAuth client ID is required.');
	}
	const serviceDigest = options.serviceToken && digest(options.serviceToken);
	const fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
	const grants = new LruCache<string, true>(maxCachedGrants);
	const pending = new Map<string, Promise<void>>();
	async function get(path: string, authorization: string) {
		const signal = AbortSignal.timeout(10000);
		let response: Response;
		try {
			response = await fetch(`https://discord.com/api/v10${path}`, {
				headers: { Authorization: authorization },
				redirect: 'error',
				signal,
			});
			if (response.status === 200) {
				const data: unknown = await response.json();
				return { status: response.status, data };
			}
			await response.body?.cancel();
		} catch (error) {
			if (timedOut(error, signal)) {
				throw new HuntCommandError(
					'authorization-timeout',
					'Discord authorization timed out before the request was processed. Try again.'
				);
			}
			throw error;
		}
		if (response.status === 429) {
			const header = response.headers.get('Retry-After');
			// Discord sends a delay in seconds; round fractional delays up.
			const delay =
				header && /^\d+(\.\d+)?$/.test(header)
					? String(Math.ceil(Number(header)))
					: header && Number.isFinite(Date.parse(header))
					? header
					: '30';
			throw new DiscordRateLimitError(delay);
		}
		return { status: response.status, data: undefined };
	}
	return async (authorization, guildId) => {
		const credential = authorization?.match(/^(Bearer|Service) ([^\s]+)$/i);
		if (!credential) {
			throw new HuntCommandError(
				'unauthorized',
				'A Discord bearer token or service credential is required.'
			);
		}
		const [, scheme, token] = credential;
		if (!/^[0-9]{1,20}$/.test(guildId)) {
			throw new HuntCommandError(
				'invalid-command',
				'Expected a Discord guild ID.'
			);
		}
		const tokenDigest = digest(token);
		const matchesService =
			serviceDigest && timingSafeEqual(tokenDigest, serviceDigest);
		if (scheme.toLowerCase() === 'service') {
			if (!matchesService) {
				throw new HuntCommandError(
					'unauthorized',
					'Invalid service credential.'
				);
			}
			return;
		}
		if (matchesService) {
			throw new HuntCommandError(
				'unauthorized',
				'Trusted-bot credentials require Service authorization.'
			);
		}
		const key = `${guildId}:${tokenDigest.toString('hex')}`;
		if (grants.get(key)) return;
		const ongoing = pending.get(key);
		if (ongoing) return ongoing;
		const check = verifyBearer(token, guildId)
			.then((expires) => {
				grants.set(key, true, expires);
			})
			.finally(() => pending.delete(key));
		pending.set(key, check);
		return check;
	};

	async function verifyBearer(
		token: string,
		guildId: string
	): Promise<number> {
		const authorizationResponse = await get(
			'/oauth2/@me',
			`Bearer ${token}`
		);
		if (authorizationResponse.status === 401) {
			throw new HuntCommandError(
				'unauthorized',
				'The Discord token is invalid or expired.'
			);
		}
		if (authorizationResponse.status === 403) {
			throw new HuntCommandError(
				'forbidden',
				'The Discord token cannot access its authorization information.'
			);
		}
		if (authorizationResponse.status !== 200) {
			throw new Error(
				`Discord OAuth authorization failed (HTTP ${authorizationResponse.status}).`
			);
		}
		const authorizationInfo = authorizationResponse.data;
		if (
			typeof authorizationInfo !== 'object' ||
			authorizationInfo === null ||
			!('application' in authorizationInfo) ||
			typeof authorizationInfo.application !== 'object' ||
			authorizationInfo.application === null ||
			!('id' in authorizationInfo.application) ||
			typeof authorizationInfo.application.id !== 'string' ||
			!/^[0-9]{1,20}$/.test(authorizationInfo.application.id)
		) {
			throw new Error(
				'Discord returned invalid OAuth authorization information.'
			);
		}
		if (authorizationInfo.application.id !== options.discordClientId) {
			throw new HuntCommandError(
				'unauthorized',
				'The Discord token was not issued for this application.'
			);
		}
		// Without a known expiry, allow a successful live check but don't cache it.
		const expires =
			'expires' in authorizationInfo &&
			typeof authorizationInfo.expires === 'string'
				? Date.parse(authorizationInfo.expires)
				: NaN;
		let after = '0';
		for (;;) {
			const response = await get(
				`/users/@me/guilds?limit=200&after=${after}`,
				`Bearer ${token}`
			);
			if (response.status === 401) {
				throw new HuntCommandError(
					'unauthorized',
					'The Discord token is invalid or expired.'
				);
			}
			if (response.status === 403) {
				throw new HuntCommandError(
					'forbidden',
					'The Discord token requires the guilds OAuth scope.'
				);
			}
			if (response.status !== 200) {
				throw new Error(
					`Discord user guild authorization failed (HTTP ${response.status}).`
				);
			}
			const guilds = response.data;
			if (!Array.isArray(guilds)) {
				throw new Error('Discord returned an invalid guild list.');
			}
			const ids: string[] = [];
			for (const guild of guilds) {
				if (
					typeof guild !== 'object' ||
					guild === null ||
					!('id' in guild) ||
					typeof guild.id !== 'string' ||
					!/^[0-9]{1,20}$/.test(guild.id)
				) {
					throw new Error('Discord returned an invalid guild list.');
				}
				ids.push(guild.id);
			}
			if (ids.includes(guildId)) {
				if (expires <= Date.now()) {
					throw new HuntCommandError(
						'unauthorized',
						'The Discord token has expired.'
					);
				}
				return expires;
			}
			if (ids.length < 200) {
				throw new HuntCommandError(
					'forbidden',
					'You are not a member of this guild.'
				);
			}
			const last = ids[ids.length - 1];
			if (BigInt(last) <= BigInt(after)) {
				throw new Error('Discord guild pagination did not advance.');
			}
			after = last;
		}
	}
}
