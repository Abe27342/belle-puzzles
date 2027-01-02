import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { createShadingModel, Shade } from '../lib/grid/shading.js';
import { vertexNeighbors } from '../lib/grid/vertex-neighbors.js';
import { formatDigit, numericGivens } from '../lib/puzzle-numbers.js';
import {
	materializeBoard,
	renderCellGivens,
	withBoardTextOutput,
	type BoardFace,
	type ContextExtended,
	type ParsedBoard,
	type Solver,
} from '../lib/index.js';

export class MinesweeperPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Minesweeper',
		instructions:
			'Enter numbers for safe cells counting mines touching an edge or corner. Use dots for unknown cells.',
		parser: MinesweeperPuzzle,
		grids: {
			square: {
				example: `.21.
23.1
.211
11..`,
			},
			hexagonal: {
				example: ` | . 1 .
< 1 1 0 0
 > . 0 .`,
			},
			triangular: {
				example: `* - * - *
. 1 1 0 .
1 1 1 . .`,
			},
		},
	});

	readonly givens: ReadonlyMap<BoardFace, number>;

	constructor(readonly board: ParsedBoard) {
		this.givens = numericGivens(board);
	}

	static fromGrid(document: GridDocument) {
		return new MinesweeperPuzzle(materializeBoard(document));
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
			(face) => (givens.has(face) ? formatDigit(givens.get(face)!) : '.')
		);
		for (const [face, count] of givens) {
			solver.add(model.variables.forceGet(face).eq(Shade.White));
			const mines = Array.from(vertexNeighbors(face), (other) =>
				model.variables.forceGet(other).eq(Shade.Black)
			);
			solver.add(
				count > mines.length
					? context.off
					: context.Exactly(mines, count)
			);
		}
		return withBoardTextOutput(board, model);
	}
}
