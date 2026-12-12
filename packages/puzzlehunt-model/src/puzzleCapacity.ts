import type { PuzzlehuntRound } from './model/types.js';

// Client-side headroom for Discord's 50 channels per category, not a document invariant.
const maxDirectPuzzles = 45;

export function getPuzzleCapacityError(
	parent: PuzzlehuntRound,
	additionalPuzzles: number
): string | undefined {
	const count = parent.children.filter(
		(child) => child.type === 'puzzle'
	).length;
	if (count + additionalPuzzles > maxDirectPuzzles) {
		return `This would put ${
			count + additionalPuzzles
		} puzzles directly in "${
			parent.name
		}". Choose another round to stay within ${maxDirectPuzzles} puzzles per round.`;
	}
}
