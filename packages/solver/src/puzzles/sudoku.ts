import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	constant,
	createFaceValueModel,
	setFixedFaceValue,
	createPolyominoRooms,
	parseNumber,
	parseTextGrids,
	parseFaceClues,
	type Point,
	type FaceGridSizeProps,
	type Context,
	type CreateOutput,
	type GridFace,
	type PolyominoRooms,
	type Solver,
	type FaceValueSolution,
	outputFactories,
} from '../lib/index.js';

export interface SudokuPuzzleProps extends FaceGridSizeProps {
	givens: { coord: Point; value: number }[];
}

type SudokuDigit = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

const blockLabels = new Map<string, string>();
parseTextGrids(
	`
AAABBBAAA
AAABBBAAA
AAABBBAAA
BBBAAABBB
BBBAAABBB
BBBAAABBB
AAABBBAAA
AAABBBAAA
AAABBBAAA
`,
	([label], coord) => blockLabels.set(JSON.stringify(coord), label)
);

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

export class SudokuPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<SudokuDigit>
> {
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

	readonly #givens = new Map<GridFace, number>();
	#blocks: PolyominoRooms;

	constructor(props: SudokuPuzzleProps) {
		super(props, sudokuOutput);
		if (props.faceWidth !== 9 || props.faceHeight !== 9) {
			throw new Error(
				`Invalid Sudoku grid size: ${props.faceWidth}x${props.faceHeight}`
			);
		}
		this.#blocks = createPolyominoRooms(this.grid, blockLabels);

		for (const { coord, value } of props.givens) {
			const face = this.grid.getFace(coord);
			if (!face.isInBounds()) {
				throw new Error(`Given at ${face} is out of bounds`);
			}
			setFixedFaceValue(this.#givens, face, value);
		}
	}

	/**
	 * @param text Text representation of the Sudoku puzzle grid.
	 */
	public static fromText(text: string) {
		return new SudokuPuzzle(
			parseFaceClues(text, ([value], coord) => parseNumber(value, coord))
		);
	}

	public override build(context: Context<string>, solver: Solver<string>) {
		const model = createFaceValueModel(context, solver, this, {
			values: [1, 2, 3, 4, 5, 6, 7, 8, 9] as const,
			fixedValues: this.#givens.entries(),
			scene: { rooms: this.#blocks },
		});

		const variables = model.variables;
		const varAt = (x: number, y: number) =>
			variables.forceGet(this.grid.getFace([x, y]));

		const { Distinct } = context;

		for (let i = 0; i < 9; i++) {
			// Distinct columns
			solver.add(
				Distinct(...Array.from({ length: 9 }, (_, j) => varAt(i, j)))
			);
			// Distinct rows
			solver.add(
				Distinct(...Array.from({ length: 9 }, (_, j) => varAt(j, i)))
			);
		}

		for (const block of this.#blocks.rooms) {
			// Distinct cells
			solver.add(
				Distinct(...block.map((face) => variables.forceGet(face)))
			);
		}

		return model;
	}
}
