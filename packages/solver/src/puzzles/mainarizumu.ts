import { registerPuzzle } from '../catalog.js';
import {
	adjacentValues,
	bindInequalityEdges,
	inequality,
	inequalityMarks,
	parseInequalityGrid,
	type Inequality,
} from '../lib/grid/latin-inequalities.js';
import { addLatinConstraints } from '../lib/grid/latin-model.js';
import {
	CellValuePuzzle,
	createCellValueModel,
	parseNumber,
	type ContextExtended,
	type GridEdge,
	type Point,
	type Solver,
	type TextGridVisitor,
	rectangularBoard,
} from '../lib/index.js';

const invalidEdge = (coord: Point) =>
	new Error(`Mainarizumu clue at ${coord} must be on an internal edge`);

export class MainarizumuPuzzle extends CellValuePuzzle<number> {
	static readonly example = `
.-.-.-.-.-.
|#>#|#>#|#|
.-.v.-.-.-.
|#|#|#|#|#|
.v.-.v.-.-.
|#>#|#|#3#|
.-.-.-.-.-.
|#|#|#>#|#|
.-.-.-.-.-.
|#|#<#|#|#|
.-.-.-.-.-.
`.trim();

	static {
		registerPuzzle({
			name: 'Mainarizumu',
			syntax: 'double-resolution',
			instructions:
				'Enter a square grid with clues on internal edges only. Use a positive number for an absolute difference, or <, >, ^, v pointing toward the smaller cell.',
			parser: MainarizumuPuzzle,
		});
	}

	readonly clues: Map<GridEdge, number | Inequality>;

	private constructor(size: number, tokens: Map<Point, string>) {
		super(rectangularBoard({ faceWidth: size, faceHeight: size }));
		this.clues = bindInequalityEdges(this, tokens, {
			invalidEdge,
			invalidSign: (coord) =>
				new Error(
					`Mainarizumu inequality at ${coord} must point toward an adjacent cell`
				),
			parseDifference(token, coord) {
				const clue = parseNumber(token, coord);
				if (clue === 0 || clue >= size) {
					throw new Error(
						`Mainarizumu difference at ${coord} must be between 1 and ${
							size - 1
						}`
					);
				}
				return clue;
			},
		});
	}

	static fromText(text: string) {
		const reject: TextGridVisitor = (_, coord) => {
			throw invalidEdge(coord);
		};
		const { width, height, tokens } = parseInequalityGrid(
			text,
			reject,
			reject
		);
		if (!width || width !== height) {
			throw new Error('Mainarizumu requires a nonempty square grid');
		}
		return new MainarizumuPuzzle(width, tokens);
	}

	get cellGivens() {
		return { marks: inequalityMarks(this.clues) };
	}

	/**
	 * Requires 1..N once per row and column. Marked edges impose either
	 * a strict inequality or an absolute difference; no cell givens or
	 * restrictions on unmarked edges beyond the Latin rules.
	 */
	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createCellValueModel(context, solver, this, {
			values: Array.from(
				{ length: this.grid.faceWidth },
				(_, i) => i + 1
			),
		});

		for (const [edge, clue] of this.clues.entries()) {
			const [a, b] = adjacentValues(edge, model.variables);
			if (typeof clue === 'number') {
				solver.add(context.Or(a.sub(b).eq(clue), b.sub(a).eq(clue)));
			} else {
				solver.add(inequality(clue, a, b));
			}
		}

		addLatinConstraints(context, solver, this.grid, model.variables);

		return model;
	}
}
