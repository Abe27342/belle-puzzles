import { renderCartesianGrid } from '../cartesian-grid-puzzle.js';
import { graphModel, type BuiltPuzzle } from '../puzzle.js';
import { CartesianGridGraph } from '../graph/cartesian-grid.js';
import type { GraphDisplay } from '../graph-output.js';
import type { GridCell, GridType } from './ast.js';
import type { BoardGraphTypes, ParsedBoard } from './board.js';
import { formatGrid } from './formatter.js';

/**
 * Give a graph-bound model text output using the board's layout.
 * Squares use the Cartesian display; other grids replace first-layer cells
 * with their bound glyphs, preserving unbound clues and holes.
 */
export function withBoardTextOutput<G extends GridType, S>(
	board: ParsedBoard<G>,
	model: BuiltPuzzle<BoardGraphTypes<G>, S>,
	cellGlyph?: (
		face: BoardGraphTypes<G>['face'],
		display: GraphDisplay<BoardGraphTypes<G>>
	) => string
) {
	return graphModel(model, (display) => {
		if (board.graph instanceof CartesianGridGraph) {
			return renderCartesianGrid(board.graph, display);
		}
		const replacements = new Map<GridCell, string>();
		for (const [face, [cell]] of board.cells) {
			const glyph = cellGlyph?.(face, display) ?? display.faces.get(face);
			if (glyph !== undefined) {
				replacements.set(cell, glyph);
			}
		}
		return formatGrid(board.document, replacements);
	});
}
