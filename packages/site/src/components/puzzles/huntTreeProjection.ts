import type {
	Puzzle,
	PuzzlehuntView,
	Round,
} from '@belle-puzzles/puzzlehunt-model';

export interface HuntTreeEntry {
	node: Round | Puzzle;
	children?: HuntTreeEntry[];
}

export type HuntTreeView = 'tree' | 'recent';

export function projectHuntTree(
	hunt: PuzzlehuntView,
	query: string,
	view: HuntTreeView,
	showSolved = true
): { entries: HuntTreeEntry[]; emptyMessage?: string } {
	const text = query.trim();
	const needle = text.toLowerCase();
	const matches = (node: Puzzle | Round) =>
		node.name.toLowerCase().includes(needle);
	const visible = (puzzle: Puzzle) => showSolved || !puzzle.answer;

	if (!hunt.rounds.length) {
		return { entries: [], emptyMessage: 'No puzzles yet!' };
	}
	if (view === 'recent') {
		const recent = hunt.puzzles.filter(
			(p) => p.status !== undefined && visible(p)
		);
		if (!recent.length) {
			return {
				entries: [],
				emptyMessage: showSolved
					? 'No puzzles have status updates yet.'
					: 'No unsolved puzzles have status updates.',
			};
		}
		const entries = recent
			.filter(matches)
			.sort(
				(a, b) => (b.lastStatusUpdate ?? 0) - (a.lastStatusUpdate ?? 0)
			)
			.map((node) => ({ node }));
		return {
			entries,
			emptyMessage: !entries.length
				? `No puzzles with status updates match “${text}”.`
				: undefined,
		};
	}

	function visit(node: Round | Puzzle, showAll: boolean): HuntTreeEntry[] {
		const include = showAll || matches(node);
		if (node.type === 'puzzle') {
			return include && visible(node) ? [{ node }] : [];
		}
		const children = node.children.flatMap((child) =>
			visit(child, include)
		);
		return include || children.length ? [{ node, children }] : [];
	}

	// The model's rounds index includes nested rounds, not just roots.
	const entries = hunt.rounds
		.filter((round) => round.parentId === undefined)
		.sort((a, b) => a.name.localeCompare(b.name))
		.flatMap((round) => visit(round, !needle));
	return {
		entries,
		emptyMessage: !entries.length
			? `No rounds or puzzles match “${text}”.`
			: undefined,
	};
}
