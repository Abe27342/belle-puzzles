import type { ExtensionCommand } from './menu.js';
import type { CompanionDirectory } from './protocol.js';

const associationTypes = ['workspace', 'sheet', 'original'] as const;
/** Which page represents a puzzle: its Belle workspace, standalone sheet, or original hunt page. */
export type AssociationType = (typeof associationTypes)[number];
/** The URL to open for a particular puzzle association, not the type of association. */
export type AssociatedUrl = string;
/** A selected hunt belongs to a Belle origin and account, not just a Discord guild. */
export type HuntIdentity = Pick<
	CompanionDirectory,
	'owner' | 'guildId' | 'huntId' | 'name'
> & { origin: string };
type Puzzle = CompanionDirectory['puzzles'][number];

/** Stable selection key; changing the display name does not change a hunt's identity. */
export function huntIdentityKey(hunt: HuntIdentity) {
	return JSON.stringify([hunt.origin, hunt.owner, hunt.guildId, hunt.huntId]);
}

/** The guild's Belle overview URL. The page must confirm which hunt and account it serves. */
export function huntOverviewUrl(hunt: HuntIdentity) {
	return `${hunt.origin}/hunt/${encodeURIComponent(hunt.guildId)}`;
}

/** Return the serialized HTTPS URL, or undefined for invalid URLs or embedded credentials. */
export function normalizeHttpsUrl(value: string) {
	const url = URL.canParse(value) && new URL(value);
	return url && url.protocol === 'https:' && !url.username && !url.password
		? url.href
		: undefined;
}

/** Extract a Sheets document ID, including from account-qualified /u/N/ URLs. */
function getSpreadsheetId(value: string) {
	const url = URL.canParse(value) && new URL(value);
	return url &&
		url.origin === 'https://docs.google.com' &&
		!url.username &&
		!url.password
		? /^\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]+)(?:\/|$)/.exec(
				url.pathname
		  )?.[1]
		: undefined;
}

/** Resolve the URL to open; a missing sheet ID or unusable original URL has no association. */
export function getAssociatedUrl(
	associationType: AssociationType,
	hunt: HuntIdentity,
	puzzle: Puzzle
): AssociatedUrl | undefined {
	switch (associationType) {
		case 'workspace':
			return `${huntOverviewUrl(hunt)}/puzzle/${encodeURIComponent(
				puzzle.id
			)}`;
		case 'sheet':
			return puzzle.sheetId && /^[\w-]+$/.test(puzzle.sheetId)
				? `https://docs.google.com/spreadsheets/d/${puzzle.sheetId}/edit`
				: undefined;
		case 'original':
			return normalizeHttpsUrl(puzzle.url);
	}
}

/**
 * Compare a tab URL to a puzzle association. Originals include query and fragment;
 * workspaces match by origin and path; sheets match by document ID, regardless of cell.
 */
export function matchesAssociatedUrl(
	value: string,
	associationType: AssociationType,
	hunt: HuntIdentity,
	puzzle: Puzzle
) {
	const target = getAssociatedUrl(associationType, hunt, puzzle);
	if (!target || !URL.canParse(value)) {
		return false;
	}
	if (associationType === 'sheet') {
		return getSpreadsheetId(value) === puzzle.sheetId;
	}
	if (associationType === 'original') {
		return normalizeHttpsUrl(value) === target;
	}
	const url = new URL(value);
	return url.origin + url.pathname === target;
}

/** Collect all matching puzzles so a shared original URL is reported as ambiguous. */
function findPageMatches(
	value: string,
	hunt: HuntIdentity,
	directory: CompanionDirectory
) {
	const matches: { puzzle: Puzzle; associationType: AssociationType }[] = [];
	for (const puzzle of directory.puzzles) {
		const associationType = associationTypes.find((type) =>
			matchesAssociatedUrl(value, type, hunt, puzzle)
		);
		if (associationType) {
			matches.push({ puzzle, associationType });
		}
	}
	return {
		matches,
		round: directory.rounds.find(
			(r) =>
				Boolean(normalizeHttpsUrl(value)) &&
				normalizeHttpsUrl(r.url) === normalizeHttpsUrl(value)
		),
	};
}

/** Determine which commands apply to the current URL using only the selected hunt's directory. */
export function describePageCommands(
	value: string,
	hunt: HuntIdentity,
	directory: CompanionDirectory,
	preferred: 'sheet' | 'workspace'
) {
	const { matches, round } = findPageMatches(value, hunt, directory);
	const enabled: ExtensionCommand[] = [];
	if (matches.length > 1) {
		return {
			status: `Several puzzles match: ${matches
				.map((m) => m.puzzle.name)
				.join(', ')}. Open the intended puzzle in Belle.`,
			enabled,
		};
	}
	const match = matches[0];
	if (match) {
		const counterpart: AssociationType =
			match.associationType === 'original' ? preferred : 'original';
		for (const type of associationTypes) {
			if (
				match.associationType !== type &&
				getAssociatedUrl(type, hunt, match.puzzle)
			) {
				enabled.push(type);
			}
		}
		if (enabled.includes(counterpart)) {
			enabled.push('counterpart');
		}
		return {
			status: `${match.puzzle.name} (${match.associationType})`,
			enabled,
			match,
			counterpart,
		} as const;
	}
	if (round) {
		return { status: `Round: ${round.name}`, enabled };
	}
	if (normalizeHttpsUrl(value) && new URL(value).origin !== hunt.origin) {
		enabled.push('add-puzzle', 'add-round');
		return { status: 'This page is not in the selected hunt.', enabled };
	}
	return {
		status: 'Open a puzzle page or spreadsheet to use puzzle commands.',
		enabled,
	};
}
