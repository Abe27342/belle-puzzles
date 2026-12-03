/** A nonempty allowlist takes precedence; otherwise handle every guild not blocked. */
export function guildRoute(
	allowed?: readonly string[],
	blocked?: readonly string[]
) {
	const allow = new Set(allowed);
	const block = new Set(blocked);
	return (guildId: string) =>
		allow.size ? allow.has(guildId) : !block.has(guildId);
}
