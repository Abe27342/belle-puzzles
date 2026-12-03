export const belleOrigin = 'https://belle-puzzles.com';
// Manifest host patterns cannot restrict ports. Check the exact development
// origins before accepting messages or looking up a tab association.
const origins = new Set([
	belleOrigin,
	'http://localhost:5173',
	'http://127.0.0.1:5173',
	'http://localhost:9000',
]);
type HuntRoute = { origin: string; hunt: string; pickerUrl: string };
export type WorkspaceRoute = HuntRoute & { kind: 'workspace'; key: string };
export type BelleRoute =
	| WorkspaceRoute
	| (HuntRoute & { kind: 'hunt' | 'picker' })
	| { kind: 'other'; origin: string };

export function route(raw: string): BelleRoute {
	const { origin, pathname, protocol } = new URL(raw);
	if (!['https:', 'http:'].includes(protocol) || !origins.has(origin))
		throw new Error('Untrusted origin.');
	const parts = pathname.split('/').map(decodeURIComponent);
	const [, section, guild, puzzle] = parts;
	const base = {
		origin,
		hunt: `${origin}/hunt/${encodeURIComponent(guild)}`,
		pickerUrl: `${origin}/workspace/${encodeURIComponent(guild)}`,
	};
	if (guild && section === 'hunt' && parts.length === 3)
		return { ...base, kind: 'hunt' };
	if (guild && section === 'workspace') {
		if (parts.length === 3) return { ...base, kind: 'picker' };
		if (puzzle && parts.length === 4)
			return {
				...base,
				kind: 'workspace',
				key: `${base.pickerUrl}/${encodeURIComponent(puzzle)}`,
			};
	}
	return { origin, kind: 'other' };
}

export function puzzleUrl(raw: string | null | undefined) {
	if (!raw) throw new Error('A puzzle HTTPS URL is required.');
	const url = new URL(raw);
	if (url.protocol !== 'https:' || url.username || url.password)
		throw new Error('Expected a puzzle HTTPS URL without credentials.');
	return url.href;
}
