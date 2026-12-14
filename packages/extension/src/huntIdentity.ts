import type { CompanionDirectory } from './protocol.js';

/** Identifies the selected hunt across Belle origins, signed-in accounts, and guilds. */
export type HuntIdentity = Pick<
	CompanionDirectory,
	'owner' | 'guildId' | 'huntId' | 'name'
> & { origin: string };

/** Stable selection key; changing the display name does not change a hunt's identity. */
export function huntIdentityKey(hunt: HuntIdentity) {
	return JSON.stringify([hunt.origin, hunt.owner, hunt.guildId, hunt.huntId]);
}

/** Compare two selections using the same identity fields as the saved selection key. */
export function sameHunt(a: HuntIdentity, b: HuntIdentity) {
	return huntIdentityKey(a) === huntIdentityKey(b);
}

/** The guild's Belle overview URL. The page must confirm which hunt and account it serves. */
export function huntOverviewUrl(hunt: HuntIdentity) {
	return `${hunt.origin}/hunt/${encodeURIComponent(hunt.guildId)}`;
}
