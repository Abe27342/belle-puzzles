import type { BoardCell, CellBoard } from '../graph/cell-board.js';
import type { FaceTile, PuzzleScene } from './scene.js';

/** Draw cell clues or answers on a parsed board without exposing Penpa point IDs. */
export function createCellScene(
	board: CellBoard,
	tile: (cell: BoardCell) =>
		| {
				layer: 'given' | 'answer';
				tile: Extract<FaceTile, { kind: 'number' | 'label' | 'shade' }>;
		  }
		| undefined,
	borderLayer?: (a: BoardCell, b: BoardCell) => 'given' | 'answer' | undefined
): PuzzleScene {
	const { type, layers } = board.layout;
	const scene: PuzzleScene =
		type === 'square'
			? {
					type,
					faceWidth: layers[0][0].tokens.length,
					faceHeight: layers[0].length,
					marks: [],
			  }
			: { type, cells: [], marks: [] };
	for (const cell of board.faces()) {
		const at = cell.address;
		const mark = tile(cell);
		if (scene.type === 'square') {
			if (mark) {
				scene.marks.push({
					...mark.tile,
					layer: mark.layer,
					x: 2 * at.x + 1,
					y: 2 * at.y + 1,
				});
			}
		} else if (scene.type === 'triangular' && at.representative) {
			scene.cells.push(at);
			if (mark) {
				scene.marks.push({ ...mark.tile, layer: mark.layer, at });
			}
		} else if (scene.type === 'hexagonal' && !at.representative) {
			scene.cells.push(at);
			if (mark) {
				scene.marks.push({ ...mark.tile, layer: mark.layer, at });
			}
		} else {
			throw new Error('Cell address does not match board geometry.');
		}
	}
	if (borderLayer) {
		for (const {
			cells: [a, b],
		} of board.edges()) {
			if (!b) {
				continue;
			}
			const layer = borderLayer(a, b);
			if (!layer) {
				continue;
			}
			const from = a.address;
			const to = b.address;
			if (scene.type === 'square') {
				const { x, y } = from;
				scene.marks.push({
					kind: 'border',
					layer,
					x: 2 * x + 1,
					y: 2 * y + 1,
					side: to.y === y ? 'right' : 'bottom',
				});
			} else if (
				scene.type === 'triangular' &&
				from.representative &&
				to.representative
			) {
				scene.marks.push({ kind: 'cell-border', layer, from, to });
			} else if (
				scene.type === 'hexagonal' &&
				!from.representative &&
				!to.representative
			) {
				scene.marks.push({ kind: 'cell-border', layer, from, to });
			} else {
				throw new Error(
					'Border addresses do not match board geometry.'
				);
			}
		}
	}
	return scene;
}
