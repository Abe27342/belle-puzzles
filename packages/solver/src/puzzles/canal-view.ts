import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import {
	blackCellsConnected,
	noBlackSquares,
	withShadingOutput,
} from '../lib/grid/connected-shading.js';
import { parseGrid } from '../lib/grid/parser.js';
import { createShadingModel, Shade } from '../lib/grid/shading.js';
import { numericGivens } from '../lib/puzzle-numbers.js';
import {
	materializeBoard,
	renderCellGivens,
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
			(face) => String(givens.get(face as GridFace) ?? '.')
		);
		solver.add(
			blackCellsConnected(context, board, model),
			noBlackSquares(context, board, model)
		);
		const lines = sightLines(board);
		const black = (face: GridFace) =>
			model.variables.forceGet(face).eq(Shade.Black);
		for (const [origin, count] of givens) {
			solver.add(
				model.variables.forceGet(origin).eq(Shade.White),
				visibleCountConstraint(
					context,
					count,
					lines.rays(origin),
					black
				)
			);
		}
		return withShadingOutput(board, model);
	}
}
