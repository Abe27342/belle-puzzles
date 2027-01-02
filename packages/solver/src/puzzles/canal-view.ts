import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import {
	cellsConnected,
	createShadingModel,
	noUniformRings,
	Shade,
} from '../lib/grid/shading.js';
import { numericGivens } from '../lib/puzzle-numbers.js';
import {
	materializeBoard,
	renderCellGivens,
	withBoardTextOutput,
	sightLines,
	visibleCountConstraint,
	type GridFace,
	type ContextExtended,
	type ParsedBoard,
	type Solver,
} from '../lib/index.js';

export class CanalViewPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Canal View',
		instructions:
			'Enter counts of consecutive shaded cells visible from each white clue in the four orthogonal directions. Use dots for empty cells.',
		parser: CanalViewPuzzle,
		grids: {
			square: {
				example: `....
.32.
..3.
3103`,
			},
		},
	});
	readonly givens: ReadonlyMap<GridFace, number>;
	constructor(readonly board: ParsedBoard<'square'>) {
		this.givens = numericGivens(board);
	}
	static fromGrid(document: GridDocument<'square'>) {
		return new CanalViewPuzzle(materializeBoard(document));
	}
	static fromText(text: string) {
		return this.fromGrid(parseGrid(text, 'square', 1));
	}
	preview() {
		return renderCellGivens(this.board, { givens: this.givens });
	}
	build(context: ContextExtended<string>, solver: Solver<string>) {
		const { board, givens } = this;
		const model = createShadingModel(
			context,
			solver,
			{ board, cellGivens: { givens } },
			{ whiteGlyph: (face) => String(givens.get(face) ?? '.') }
		);
		solver.add(
			cellsConnected(context, board, model, Shade.Black),
			noUniformRings(context, board, model, Shade.Black)
		);
		const lines = sightLines(board);
		for (const [origin, count] of givens) {
			solver.add(
				model.isWhite(origin),
				visibleCountConstraint(
					context,
					count,
					lines.rays(origin),
					model.isBlack
				)
			);
		}
		return withBoardTextOutput(board, model);
	}
}
