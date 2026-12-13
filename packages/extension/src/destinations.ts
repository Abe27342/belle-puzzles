import type { Command } from './menu.js';
import type { CompanionDirectory } from './protocol.js';

export type Role = 'workspace' | 'sheet' | 'original';
export type Hunt = Pick<
	CompanionDirectory,
	'owner' | 'guildId' | 'huntId' | 'name'
> & { origin: string };
type Puzzle = CompanionDirectory['puzzles'][number];

export function huntKey(hunt: Hunt) {
	return JSON.stringify([hunt.origin, hunt.owner, hunt.guildId, hunt.huntId]);
}

export function huntPath(hunt: Hunt) {
	return `${hunt.origin}/hunt/${encodeURIComponent(hunt.guildId)}`;
}

export function httpsAddress(value: string) {
	const url = URL.canParse(value) && new URL(value);
	return url && url.protocol === 'https:' && !url.username && !url.password
		? url.href
		: undefined;
}

function sheetId(value: string) {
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

export function destination(role: Role, hunt: Hunt, puzzle: Puzzle) {
	switch (role) {
		case 'workspace':
			return `${huntPath(hunt)}/puzzle/${encodeURIComponent(puzzle.id)}`;
		case 'sheet':
			return puzzle.sheetId && /^[\w-]+$/.test(puzzle.sheetId)
				? `https://docs.google.com/spreadsheets/d/${puzzle.sheetId}/edit`
				: undefined;
		case 'original':
			return httpsAddress(puzzle.url);
	}
}

export function isDestination(
	value: string,
	role: Role,
	hunt: Hunt,
	puzzle: Puzzle
) {
	const target = destination(role, hunt, puzzle);
	if (!target || !URL.canParse(value)) {
		return false;
	}
	if (role === 'sheet') {
		return sheetId(value) === puzzle.sheetId;
	}
	if (role === 'original') {
		return httpsAddress(value) === target;
	}
	const url = new URL(value);
	return url.origin + url.pathname === target;
}

export function classify(
	value: string,
	hunt: Hunt,
	directory: CompanionDirectory
) {
	const matches: { puzzle: Puzzle; role: Role }[] = [];
	for (const puzzle of directory.puzzles) {
		const role = (['workspace', 'sheet', 'original'] as const).find((r) =>
			isDestination(value, r, hunt, puzzle)
		);
		if (role) {
			matches.push({ puzzle, role });
		}
	}
	return {
		matches,
		round: directory.rounds.find(
			(r) =>
				Boolean(httpsAddress(value)) &&
				httpsAddress(r.url) === httpsAddress(value)
		),
	};
}

export function describe(
	value: string,
	hunt: Hunt,
	directory: CompanionDirectory,
	preferred: 'sheet' | 'workspace'
) {
	const { matches, round } = classify(value, hunt, directory);
	const enabled: Command[] = [];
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
		const counterpart: Role =
			match.role === 'original' ? preferred : 'original';
		for (const r of ['workspace', 'sheet', 'original'] as const) {
			if (match.role !== r && destination(r, hunt, match.puzzle)) {
				enabled.push(r);
			}
		}
		if (enabled.includes(counterpart)) {
			enabled.push('counterpart');
		}
		return {
			status: `${match.puzzle.name} (${match.role})`,
			enabled,
			match,
			counterpart,
		} as const;
	}
	if (round) {
		return { status: `Round: ${round.name}`, enabled };
	}
	if (httpsAddress(value) && new URL(value).origin !== hunt.origin) {
		enabled.push('add-puzzle', 'add-round');
		return { status: 'This page is not in the selected hunt.', enabled };
	}
	return {
		status: 'Open a puzzle page or spreadsheet to use puzzle commands.',
		enabled,
	};
}
