import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import {
	blackCellsIndependent,
	createShadingModel,
	Shade,
	whiteCellsConnected,
} from '../lib/grid/shading.js';
import { clueError, numericGivens } from '../lib/puzzle-numbers.js';
import {
	materializeBoard,
	renderCellGivens,
	sightLines,
	visibleCountConstraint,
	withBoardTextOutput,
	type BoardFace,
	type ContextExtended,
	type ParsedBoard,
	type Solver,
} from '../lib/index.js';

export class KuromasuPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Kuromasu',
		instructions:
			'Enter positive clues counting visible white cells, including the clue itself. Count each cell once.',
		parser: KuromasuPuzzle,
		grids: {
			square: {
				example: `..9.....8..
........7..
....[12].....[16]
9..........
.[10].........
..[12].8.[11].3..
.........3.
..........3
7.....2....
..7........
..2.....5..`,
			},
			hexagonal: {
				example: ` | . 6 .
< . . . 5
 > 4 . .`,
			},
			triangular: {
				example: `* - * - *
. . 7 5 .
. . . . 6
. . . . .`,
			},
		},
	});

	readonly givens: ReadonlyMap<BoardFace, number>;
	constructor(readonly board: ParsedBoard) {
		this.givens = numericGivens(board);
		for (const [face, value] of this.givens) {
			if (!value) {
				throw clueError(
					board,
					face,
					'Expected a positive Kuromasu clue.'
				);
			}
		}
	}

	static fromGrid(document: GridDocument) {
		return new KuromasuPuzzle(materializeBoard(document));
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
			(face) => String(givens.get(face) ?? '.')
		);
		solver.add(blackCellsIndependent(context, board, model));
		solver.add(
			whiteCellsConnected(
				context,
				board,
				model,
				givens.keys().next().value
			)
		);
		const white = (face: BoardFace) =>
			model.variables.forceGet(face).eq(Shade.White);
		const lines = sightLines(board);
		for (const [origin, count] of givens) {
			// The clue cell must be white and counts itself toward the total.
			solver.add(
				white(origin),
				visibleCountConstraint(
					context,
					count - 1,
					lines.rays(origin),
					white
				)
			);
		}
		return withBoardTextOutput(board, model);
	}
}
