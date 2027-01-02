import { registerPuzzle } from '../catalog.js';
import {
	addDistinctGroups,
	addLatinConstraints,
} from '../lib/grid/latin-model.js';
import {
	CellValuePuzzle,
	constant,
	createCellValueModel,
	partitionRooms,
	parseNumber,
	parseFaceClues,
	type ParsedFaceClues,
	type Context,
	type CreateOutput,
	type GridFace,
	type PolyominoRooms,
	type Solver,
	outputFactories,
} from '../lib/index.js';

export type SudokuPuzzleProps = ParsedFaceClues<number>;

type SudokuDigit = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

const sudokuOutput: CreateOutput = (grid) => {
	const output = outputFactories.faceOnlyGrid(grid);
	for (const face of grid.faces()) {
		const [x, y] = face.coord('singleGrid');
		const columnSeparator = x > 0 && x % 3 === 0;
		const rowSeparator = y > 0 && y % 3 === 0;
		if (columnSeparator) {
			output.edges.set(face.namedEdges.left, constant('|'));
		}
		if (rowSeparator) {
			output.edges.set(face.namedEdges.top, constant('-'));
		}
		if (columnSeparator && rowSeparator) {
			output.vertices.set(grid.getVertex([x, y]), constant('+'));
		}
	}
	return output;
};

export class SudokuPuzzle extends CellValuePuzzle<SudokuDigit> {
	// https://en.wikipedia.org/wiki/Sudoku
	static readonly example = `
53..7....
6..195...
.98....6.
8...6...3
4..8.3..1
7...2...6
.6....28.
...419..5
....8..79
`.trim();

	static {
		registerPuzzle({
			name: 'Sudoku',
			instructions:
				'Enter nine rows of nine cells. Use digits 1-9 for givens.',
			parser: SudokuPuzzle,
		});
	}

	readonly #givens: Map<GridFace, number>;
	readonly #blocks: PolyominoRooms;

	constructor({ board, givens }: SudokuPuzzleProps) {
		super(board, sudokuOutput);
		const { faceWidth, faceHeight } = this.grid;
		if (faceWidth !== 9 || faceHeight !== 9) {
			throw new Error(
				`Invalid Sudoku grid size: ${faceWidth}x${faceHeight}`
			);
		}
		this.#givens = givens;
		this.#blocks = partitionRooms(board, (face) => {
			const [x, y] = face.coord();
			return `${Math.floor(x / 3)},${Math.floor(y / 3)}`;
		});
	}

	/**
	 * @param text Text representation of the Sudoku puzzle grid.
	 */
	public static fromText(text: string) {
		return new SudokuPuzzle(
			parseFaceClues(text, ([value], coord) => parseNumber(value, coord))
		);
	}

	get cellGivens() {
		return { givens: this.#givens, rooms: this.#blocks };
	}

	/** Fixes givens and requires 1..9 once per row, column and 3×3 block. No diagonal constraints. */
	public override buildModel(
		context: Context<string>,
		solver: Solver<string>
	) {
		const model = createCellValueModel(context, solver, this, {
			values: [1, 2, 3, 4, 5, 6, 7, 8, 9] as const,
			fixedValues: this.#givens,
		});

		addLatinConstraints(context, solver, this.grid, model.variables);
		addDistinctGroups(context, solver, model.variables, this.#blocks.rooms);

		return model;
	}
}
