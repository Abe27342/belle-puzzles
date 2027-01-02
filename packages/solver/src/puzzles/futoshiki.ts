import { registerPuzzle } from '../catalog.js';
import { LatinPuzzle } from '../lib/grid/latin-model.js';
import {
	adjacentValues,
	bindInequalityEdges,
	inequality,
	inequalityMarks,
	parseInequalityGrid,
	type Inequality,
} from '../lib/grid/latin-inequalities.js';
import {
	outputFactories,
	parseNumber,
	rectangularBoard,
	type Board,
	type ContextExtended,
	type GridEdge,
	type GridFace,
	type Point,
	type Solver,
} from '../lib/index.js';

export class FutoshikiPuzzle extends LatinPuzzle {
	static readonly example = `
.-.-.-.
|#<#<#|
.-.^.-.
|#|#>#|
.^.-.-.
|3|#|#|
.-.-.-.
`.trim();

	static {
		registerPuzzle({
			name: 'Futoshiki',
			syntax: 'double-resolution',
			instructions:
				'Enter a square grid with numbers or # in cells. On internal edges use <, >, ^ or v pointing at the smaller number. Each row and column contains 1 through the side length.',
			parser: FutoshikiPuzzle,
		});
	}

	readonly inequalities: Map<GridEdge, Inequality>;

	private constructor(
		board: Board<'square'>,
		givens: Map<GridFace, number>,
		tokens: Map<Point, string>
	) {
		super(board, givens, board.graph.faceWidth, outputFactories.linedGrid);
		const invalid = (coord: Point) =>
			new Error(
				`Expected an inequality between adjacent cells at ${coord}`
			);
		this.inequalities = bindInequalityEdges<never>(this, tokens, {
			invalidEdge: invalid,
			invalidSign: invalid,
		});
	}

	static fromText(text: string) {
		const numbers = new Map<Point, number>();
		const { width, height, tokens } = parseInequalityGrid(
			text,
			([token], coord) => numbers.set(coord, parseNumber(token, coord)),
			(_, coord) => {
				throw new Error(`Unexpected vertex clue at ${coord}`);
			}
		);
		const board = rectangularBoard({
			faceWidth: width,
			faceHeight: height,
		});
		const givens = new Map(
			Array.from(
				numbers,
				([{ x, y }, value]) =>
					[
						board.graph.getFace([(x - 1) / 2, (y - 1) / 2]),
						value,
					] as const
			)
		);
		return new FutoshikiPuzzle(board, givens, tokens);
	}

	override get cellGivens() {
		return {
			givens: this.givens,
			marks: inequalityMarks(this.inequalities),
		};
	}

	/**
	 * Fixes cell givens, requires 1..N once per row and column and applies
	 * strict inequalities on marked edges only. No difference constraints.
	 */
	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = super.buildModel(context, solver);
		for (const [edge, sign] of this.inequalities) {
			const [a, b] = adjacentValues(edge, model.variables);
			solver.add(inequality(sign, a, b));
		}
		return model;
	}
}
