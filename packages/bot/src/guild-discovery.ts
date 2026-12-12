import { createHash } from 'node:crypto';
import { LruCache } from '@belle-puzzles/puzzlehunt-model/lruCache';
import type { Guild } from 'discord.js';

interface GuildDiscoveryOptions {
	/** Maximum entries in each of the identity and membership caches. Defaults to 1,000. */
	capacity?: number;
	/** Milliseconds from lookup to expiry, regardless of reads. Defaults to one hour. */
	lifetimeMs?: number;
}

const discoveryErrorMessages = {
	401: 'User is unauthenticated.',
	403: 'User is not authorized to list mutual servers.',
	429: 'Too many requests. Try again later.',
};

export class DiscordDiscoveryError extends Error {
	constructor(
		readonly status: 401 | 403 | 429,
		readonly retryAfter: string | null
	) {
		super(discoveryErrorMessages[status]);
	}
}

async function discordGet(path: string, token: string): Promise<unknown> {
	const response = await fetch(`https://discord.com/api/v10${path}`, {
		headers: { Authorization: `Bearer ${token}` },
		redirect: 'error',
		signal: AbortSignal.timeout(10000),
	});
	if (response.ok) return response.json();
	await response.body?.cancel();
	const { status } = response;
	if (status === 401 || status === 403 || status === 429)
		throw new DiscordDiscoveryError(
			status,
			response.headers.get('Retry-After')
		);
	throw new Error(`Discord guild discovery returned HTTP ${status}.`);
}

function discordId(value: unknown): string {
	if (
		!value ||
		typeof value !== 'object' ||
		!('id' in value) ||
		typeof value.id !== 'string' ||
		!value.id
	)
		throw new Error('Discord returned a record without an ID.');
	return value.id;
}

/**
 * Lists the guilds a user shares with Belle for the website's server picker.
 * Each lookup uses the current display metadata of the guilds Belle serves.
 *
 * @remarks
 * Reuse one instance across requests to avoid calling Discord on each visit.
 * Identity and membership results may be stale until their cache entries expire; use them for
 * discovery, not to authorize access to a hunt.
 */
export class GuildDiscovery {
	private readonly userByTokenDigest: LruCache<string, string>;
	private readonly guildsByUser: LruCache<string, readonly string[]>;
	private readonly lifetimeMs: number;

	constructor(
		private readonly getServedGuild: (
			id: string
		) => Pick<Guild, 'name' | 'icon'> | undefined,
		{ capacity = 1000, lifetimeMs = 60 * 60 * 1000 }: GuildDiscoveryOptions = {}
	) {
		if (!Number.isFinite(lifetimeMs) || lifetimeMs < 0)
			throw new RangeError('Cache lifetime must be finite and nonnegative.');
		this.userByTokenDigest = new LruCache(capacity);
		this.guildsByUser = new LruCache(capacity);
		this.lifetimeMs = lifetimeMs;
	}

	/**
	 * Identifies the caller without listing guilds. The returned lookup is bound
	 * to that identity and token so callers can check quota before listing guilds.
	 * @param userToken - The user's Discord OAuth bearer token, so Belle can
	 * identify the caller (`identify` scope) and read their memberships
	 * (`guilds` scope) without trusting a client-supplied user ID or guild list.
	 */
	async identify(userToken: string) {
		const digest = createHash('sha256').update(userToken).digest('hex');
		let discordUserId = this.userByTokenDigest.get(digest);
		if (!discordUserId) {
			discordUserId = discordId(await discordGet('/users/@me', userToken));
			this.userByTokenDigest.set(
				digest,
				discordUserId,
				Date.now() + this.lifetimeMs
			);
		}
		return {
			discordUserId,
			getMutualGuilds: () => this.getMutualGuilds(userToken, discordUserId),
		};
	}

	private async getMutualGuilds(token: string, userId: string) {
		const ids = await this.getUserGuildIds(token, userId);
		return ids.flatMap((id) => {
			const guild = this.getServedGuild(id);
			return guild?.name
				? [{ id, name: guild.name, icon: guild.icon ?? null }]
				: [];
		});
	}

	private async getUserGuildIds(
		token: string,
		userId: string
	): Promise<readonly string[]> {
		const cached = this.guildsByUser.get(userId);
		if (cached) return cached;

		// 200 covers Discord's maximum number of guilds for a user.
		const guilds = await discordGet('/users/@me/guilds?limit=200', token);
		if (!Array.isArray(guilds))
			throw new Error('Discord returned an invalid guild list.');
		const ids = guilds.map(discordId);
		this.guildsByUser.set(userId, ids, Date.now() + this.lifetimeMs);
		return ids;
	}
}
