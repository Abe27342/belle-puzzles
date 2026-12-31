import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	constant,
	createFaceValueModel,
	numericTile,
	outputFactories,
	parseFaceClues,
	parseNumber,
	twoByTwoBlocks,
	type ContextExtended,
	type FaceValueSolution,
	type GridFace,
	type ParsedFaceClues,
	type Solver,
} from '../lib/index.js';

export type MochikoroPuzzleProps = ParsedFaceClues<number>;

enum Shade {
	White,
	Black,
}

export class MochikoroPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<Shade>
> {
	// https://www.cross-plus-a.com/html/cros7mch.htm
	static readonly example = `
...6......
.....2....
2......6..
..........
..........
......6...
8......9..
..........
3.........
..........
`.trim();

	static {
		registerPuzzle({
			name: 'Mochikoro',
			aliases: ['Mochinuri'],
			instructions:
				'Enter a grid of island sizes, using dots for empty cells. Enclose multi-digit numbers in brackets.',
			parser: MochikoroPuzzle,
		});
	}

	readonly #givens = new Map<GridFace, number>();

	constructor(props: MochikoroPuzzleProps) {
		super(props, outputFactories.faceOnlyGrid);
		for (const { coord, value } of props.givens) {
			const face = this.grid.getFace(coord);
			if (!face.isInBounds()) {
				throw new Error(`Mochikoro clue at ${coord} is out of bounds`);
			}
			if (!Number.isSafeInteger(value) || value < 1) {
				throw new Error(
					`Expected a positive Mochikoro clue at ${coord}`
				);
			}
			this.#givens.set(face, value);
		}
	}

	static fromText(text: string) {
		return new MochikoroPuzzle(
			parseFaceClues(text, ([value], coord) => parseNumber(value, coord))
		);
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const { And, Exactly, Implies, Not } = context;
		const grid = this.grid;
		const model = createFaceValueModel(context, solver, this, {
			values: [Shade.White, Shade.Black],
			glyphs: { [Shade.White]: '.', [Shade.Black]: '#' },
			scene: {
				tile: (shade) => ({
					kind: shade === Shade.Black ? 'shade' : 'blank',
				}),
				givens: new Map(
					Array.from(this.#givens, ([face, value]) => [
						face,
						[numericTile(value)],
					])
				),
			},
		});
		const isWhite = (face: GridFace) =>
			model.variables.forceGet(face).eq(Shade.White);

		const { noTwoByTwoSatisfies, eightNeighbors } =
			context.gridConstraints(grid);
		solver.add(
			noTwoByTwoSatisfies('face', (face) =>
				model.variables.forceGet(face).eq(Shade.Black)
			)
		);

		// This enforces that every white component is a rectangle: any non-rectangular arrangement
		// exhibits an L-shaped inside corner, which takes the form of 3 white cells and 1 black cell.
		for (const block of twoByTwoBlocks(grid.faces())) {
			solver.add(Not(Exactly(block.map(isWhite), 3)));
		}

		const clues = [...this.#givens.keys()];
		solver.add(
			context
				.graphConstraints(grid)
				.isConnected(
					model.variables,
					(v) => v.eq(Shade.White),
					clues.length ? [clues[0]] : undefined,
					eightNeighbors
				)
		);

		// Assign each cell in the grid to an island ID, representing the index of the top-left
		// cell of the rectangle it belongs to. This enables an easy representation of the rectangle's
		// area: how many cells are assigned the same value in `islands` as each clue cell.
		const faces = Array.from(grid.faces());
		const islands = context.ints(faces, { name: 'island' });
		for (const [index, face] of faces.entries()) {
			const id = islands.forceGet(face);
			const predecessors = [face.up, face.left].filter((f) =>
				f.isInBounds()
			);
			solver.add(
				Implies(Not(isWhite(face)), id.eq(-1)),
				Implies(
					And(isWhite(face), context.None(predecessors.map(isWhite))),
					id.eq(index)
				)
			);
			for (const neighbor of predecessors) {
				solver.add(
					Implies(
						And(isWhite(face), isWhite(neighbor)),
						id.eq(islands.forceGet(neighbor))
					)
				);
			}
		}

		if (clues.length > 1) {
			// Each clue must belong to a distinct island.
			solver.add(
				context.Distinct(...clues.map((face) => islands.forceGet(face)))
			);
		}
		for (const [face, size] of this.#givens) {
			const id = islands.forceGet(face);
			solver.add(
				isWhite(face),
				Exactly(
					Array.from(islands.values(), (other) => other.eq(id)),
					size
				)
			);
			model.output.faces.set(face, constant(size));
		}
		return model;
	}
}
