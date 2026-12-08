import { createHash } from 'node:crypto';
import { LruCache } from '@belle-puzzles/puzzlehunt-model/lruCache';

const capacity = 1000;
const lifetimeMs = 60 * 60 * 1000;

export class DiscordDiscoveryError extends Error {
	constructor(
		readonly status: 401 | 403 | 429,
		readonly retryAfter: string | null
	) {
		super(
			status === 429
				? 'Discord guild discovery is rate limited.'
				: 'Discord did not authorize guild discovery.'
		);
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

/** Cached memberships are for the server picker only, never for authorizing access to a hunt. */
export class GuildDiscovery {
	private readonly userByTokenDigest = new LruCache<string, string>(capacity);
	private readonly guildsByUser = new LruCache<string, readonly string[]>(
		capacity
	);

	async userGuildIds(token: string): Promise<readonly string[]> {
		const digest = createHash('sha256').update(token).digest('hex');
		let userId = this.userByTokenDigest.get(digest);
		if (!userId) {
			userId = discordId(await discordGet('/users/@me', token));
			this.userByTokenDigest.set(digest, userId, Date.now() + lifetimeMs);
		}
		const cached = this.guildsByUser.get(userId);
		if (cached) return cached;

		// 200 covers Discord's maximum number of guilds for a user.
		const guilds = await discordGet('/users/@me/guilds?limit=200', token);
		if (!Array.isArray(guilds))
			throw new Error('Discord returned an invalid guild list.');
		const ids = guilds.map(discordId);
		this.guildsByUser.set(userId, ids, Date.now() + lifetimeMs);
		return ids;
	}
}
