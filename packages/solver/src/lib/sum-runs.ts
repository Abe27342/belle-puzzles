import type { CartesianGridGraph, GridFace } from './graph/index.js';
import { givenAt, type SceneMark } from './scene/scene.js';
import { parseNumber, type LocatedClue } from './text-grid.js';

export interface SumRunBoard {
	/** Both unused cells (`#`) and numbered clue cells interrupt runs. */
	blocked: Set<GridFace>;
	/** All remaining faces, including cells with Tilepaint labels. */
	playable: GridFace[];
	/** Scene marks for the blocked cells, including the diagonal clues. */
	clues: SceneMark[];
	/** One run per number, so a paired clue contributes two runs. */
	runs: {
		/** Target digit sum in Kakuro or shaded-cell count in Tilepaint. */
		sum: number;
		/** Playable faces in order from the clue, stopping before the next blocked cell or at the grid edge. */
		faces: GridFace[];
	}[];
}

/**
 * Build a board from Kakuro-style clues. Pass only non-playable cells in `givens`.
 * A single number applies to the only open direction; `3\5` means 3 down and 5 across.
 */
export function createSumRuns(
	grid: CartesianGridGraph,
	givens: LocatedClue<string>[],
	puzzleName: 'Kakuro' | 'Tilepaint'
): SumRunBoard {
	const blocked = new Set(givens.map(({ coord }) => grid.getFace(coord)));
	const isOpen = (face: GridFace) => face.isInBounds() && !blocked.has(face);
	const playable = Array.from(grid.faces()).filter(isOpen);
	const clues: SceneMark[] = [];
	const runs: SumRunBoard['runs'] = [];
	for (const { coord, value: token } of givens) {
		const face = grid.getFace(coord);
		if (token === '#') {
			clues.push(givenAt(face.center, { kind: 'shade' }));
			continue;
		}
		const canGoDown = isOpen(face.down);
		const canGoAcross = isOpen(face.right);
		const parts = token.split('\\');
		if (
			parts.length !== (canGoDown && canGoAcross ? 2 : 1) ||
			(!canGoAcross && !canGoDown)
		) {
			throw new Error(
				`${puzzleName} clue at ${coord} must match the open runs below and to the right`
			);
		}
		const sums = parts.map((part) => {
			const sum = parseNumber(part, coord);
			if (puzzleName === 'Kakuro' && sum === 0) {
				throw new Error(`Expected a positive Kakuro sum at ${coord}`);
			}
			return sum;
		});
		const down = canGoDown ? sums[0] : undefined;
		const across = canGoAcross ? sums[sums.length - 1] : undefined;
		clues.push(givenAt(face.center, { kind: 'kakuro-clue', down, across }));

		for (const [step, sum] of [
			['down', down],
			['right', across],
		] as const) {
			if (sum === undefined) {
				continue;
			}
			const faces: GridFace[] = [];
			for (let next = face[step]; isOpen(next); next = next[step]) {
				faces.push(next);
			}
			runs.push({ sum, faces });
		}
	}
	return { blocked, playable, clues, runs };
}
