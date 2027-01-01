import { renderCartesianGrid } from '../cartesian-grid-puzzle.js';
import { graphModel, type BuiltPuzzle } from '../puzzle.js';
import type { GridCell } from './ast.js';
import type { BoardGraphTypes, ParsedBoard } from './board.js';
import { formatGrid } from './formatter.js';

/**
 * Give a graph-bound model text output using the board's layout.
 * Squares use the Cartesian display; other grids replace first-layer cells
 * with their bound glyphs, preserving unbound clues and holes.
 */
export function withBoardTextOutput<B extends ParsedBoard, S>(
	board: B,
	model: BuiltPuzzle<BoardGraphTypes<B['gridType']>, S>
) {
	return graphModel(model, (display) => {
		if (board.gridType === 'square') {
			return renderCartesianGrid(board.graph, display);
		}
		const replacements = new Map<GridCell, string>();
		for (const [face, [cell]] of board.cells) {
			const glyph = display.faces.get(face);
			if (glyph !== undefined) {
				replacements.set(cell, glyph);
			}
		}
		return formatGrid(board.document, replacements);
	});
}
