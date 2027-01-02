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
	type GridFace,
	type Bool,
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
		for (const [origin, count] of givens) {
			solver.add(model.variables.forceGet(origin).eq(Shade.White));
			const visible: Bool<string>[] = [];
			for (const ray of lines.rays(origin)) {
				let clear = context.on;
				for (const face of ray) {
					if (givens.has(face)) {
						break;
					}
					clear = clear.and(
						model.variables.forceGet(face).eq(Shade.Black)
					);
					visible.push(clear);
				}
			}
			solver.add(
				count > visible.length
					? context.off
					: context.Exactly(visible, count)
			);
		}
		return withShadingOutput(board, model);
	}
}
