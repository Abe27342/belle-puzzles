import { createHash, timingSafeEqual } from 'node:crypto';
import { HuntCommandError } from '@belle-puzzles/puzzlehunt-model/document';
import type { HuntAuthorizer, HuntPrincipal } from './app.js';
import { LruCache } from './lruCache.js';

export interface DiscordHuntAuthorizerOptions {
	readonly discordClientId: string;
	readonly serviceToken?: string;
	readonly fetch?: typeof globalThis.fetch;
}

function digest(token: string): Buffer {
	return createHash('sha256').update(token).digest();
}

export class DiscordRateLimitError extends Error {
	constructor(readonly retryAfter: string) {
		super('Discord authorization is rate limited. Try again later.');
	}
}

const maxCachedGrants = 4096;
const guildIdPattern = /^[0-9]{1,20}$/;

/** People prove guild membership through this application's OAuth; the single trusted bot authenticates locally. */
export function createDiscordHuntAuthorizer(
	options: DiscordHuntAuthorizerOptions
): HuntAuthorizer {
	if (!/^[0-9]{1,20}$/.test(options.discordClientId)) {
		throw new Error('A Discord OAuth client ID is required.');
	}
	const serviceDigest = options.serviceToken && digest(options.serviceToken);
	const fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
	const grants = new LruCache<string, HuntPrincipal>(maxCachedGrants);
	const pending = new Map<string, Promise<HuntPrincipal>>();
	async function get(path: string, authorization: string): Promise<Response> {
		const response = await fetch(`https://discord.com/api/v10${path}`, {
			headers: { Authorization: authorization },
			redirect: 'error',
			signal: AbortSignal.timeout(10000),
		});
		if (response.status !== 200) {
			await response.body?.cancel();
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
		return response;
	}
	function authorizeService(
		authorization: string | undefined,
		guildId: string
	) {
		const token = authorization?.match(/^Service (\S+)$/i)?.[1];
		if (
			token &&
			serviceDigest &&
			guildIdPattern.test(guildId) &&
			timingSafeEqual(digest(token), serviceDigest)
		) {
			return { kind: 'service' } as const;
		}
	}

	const authorize: HuntAuthorizer = async (authorization, guildId) => {
		const credential = authorization?.match(/^(Bearer|Service) ([^\s]+)$/i);
		if (!credential) {
			throw new HuntCommandError(
				'unauthorized',
				'A Discord bearer token or service credential is required.'
			);
		}
		const [, scheme, token] = credential;
		if (!guildIdPattern.test(guildId)) {
			throw new HuntCommandError(
				'invalid-command',
				'Expected a Discord guild ID.'
			);
		}
		if (scheme.toLowerCase() === 'service') {
			const principal = authorizeService(authorization, guildId);
			if (principal) {
				return principal;
			}
			throw new HuntCommandError(
				'unauthorized',
				'Invalid service credential.'
			);
		}
		const tokenDigest = digest(token);
		if (serviceDigest && timingSafeEqual(tokenDigest, serviceDigest)) {
			throw new HuntCommandError(
				'unauthorized',
				'Trusted-bot credentials require Service authorization.'
			);
		}
		const key = `${guildId}:${tokenDigest.toString('hex')}`;
		const cached = grants.get(key);
		if (cached) {
			return cached;
		}
		const ongoing = pending.get(key);
		if (ongoing) {
			return ongoing;
		}
		const check = verifyBearer(token, guildId)
			.then(({ userId, expires }) => {
				const principal: HuntPrincipal = { kind: 'user', userId };
				grants.set(key, principal, expires);
				return principal;
			})
			.finally(() => pending.delete(key));
		pending.set(key, check);
		return check;
	};
	return Object.assign(authorize, { authorizeService });

	async function verifyBearer(
		token: string,
		guildId: string
	): Promise<{ userId: string; expires: number }> {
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
		const authorizationInfo: unknown = await authorizationResponse.json();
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
		if (!('user' in authorizationInfo)) {
			throw new HuntCommandError(
				'forbidden',
				'The Discord token requires the identify OAuth scope.'
			);
		}
		if (
			typeof authorizationInfo.user !== 'object' ||
			authorizationInfo.user === null ||
			!('id' in authorizationInfo.user) ||
			typeof authorizationInfo.user.id !== 'string' ||
			!/^[0-9]{1,20}$/.test(authorizationInfo.user.id)
		) {
			throw new Error('Discord returned an invalid OAuth user ID.');
		}
		const userId = authorizationInfo.user.id;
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
			const guilds: unknown = await response.json();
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
				return { userId, expires };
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
