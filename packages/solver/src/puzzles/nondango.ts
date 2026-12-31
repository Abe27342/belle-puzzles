import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	createValueSceneRenderer,
	createPolyominoRooms,
	createValueModel,
	Direction,
	parseTextGrids,
	tileGlyph,
	type ContextExtended,
	type FaceTile,
	type FaceValueSolution,
	type GridFace,
	type Point,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

export interface NondangoPuzzleProps
	extends Omit<PolyominoBoardSpec, 'givens'> {
	circles: Point[];
}

enum Shade {
	White,
	Black,
}

function circleTile(shade: Shade): FaceTile {
	return { kind: 'circle', fill: shade === Shade.Black ? 'black' : 'white' };
}

export class NondangoPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<Shade>
> {
	static readonly example = `
AABBCDEEEF
AGHHCDDEFF
AGGIJDKKLL
MGIIJNKKOO
MPPPNNNQRR
MMPSSSQQQR
TTUUSVWWXR
YYUUZVWXXa
bbcZZdeeXa
bcccZdffaa

o..o..oo.o
ooo.o.o.o.
.o..ooo..o
...oooo.o.
o..o.o..o.
.oo.o.oo.o
.o.oooo...
oo.o.o.o.o
.oooo.oooo
o.o..o.o..
`.trim();

	static {
		registerPuzzle({
			name: 'Nondango',
			instructions:
				'Enter two equally sized grids separated by a blank line: room labels first, then o for each circle and . for each empty cell.',
			parser: NondangoPuzzle,
		});
	}

	readonly #partition: PolyominoRooms;
	readonly #circles: Set<GridFace>;

	constructor(props: NondangoPuzzleProps) {
		super(props);
		this.#partition = createPolyominoRooms(
			this.grid,
			props.polyominoGrid,
			this.output
		);
		this.#circles = new Set(props.circles.map((p) => this.grid.getFace(p)));
	}

	public static fromText(text: string) {
		const polyominoGrid = new Map<string, string>();
		const circles: Point[] = [];
		const { width, height } = parseTextGrids(
			text,
			([label, mark], coord) => {
				polyominoGrid.set(JSON.stringify(coord), label);
				if (mark === 'o' || mark === 'O') {
					circles.push(coord);
				} else if (mark !== '.') {
					throw new Error(`Invalid circle mark at ${coord}: ${mark}`);
				}
			},
			{ gridCount: 2 }
		);
		return new NondangoPuzzle({
			faceWidth: width,
			faceHeight: height,
			polyominoGrid,
			circles,
		});
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const { Exactly, Not, And } = context;
		const model = createValueModel(context, solver, {
			keys: this.#circles,
			values: [Shade.White, Shade.Black],
			output: this.output,
			bind: (output, face, binding) => output.faces.set(face, binding),
			name: (face) => `f_${face}`,
			glyphs: () => ({
				[Shade.White]: tileGlyph(circleTile(Shade.White)),
				[Shade.Black]: tileGlyph(circleTile(Shade.Black)),
			}),
		});
		model.renderScene = createValueSceneRenderer(this.grid, {
			rooms: this.#partition,
			tile: circleTile,
		});

		for (const room of this.#partition.rooms) {
			solver.add(
				Exactly(
					room
						.filter((face) => this.#circles.has(face))
						.map((face) =>
							model.variables.forceGet(face).eq(Shade.Black)
						),
					1
				)
			);
		}

		for (const a of this.#circles) {
			for (const direction of [
				Direction.E,
				Direction.S,
				Direction.SE,
				Direction.SW,
			]) {
				const b = a.translate(direction);
				const c = b.translate(direction);
				if (this.#circles.has(b) && this.#circles.has(c)) {
					const threeInARow = [a, b, c];
					for (const shade of [Shade.Black, Shade.White]) {
						solver.add(
							Not(
								And(
									...threeInARow.map((face) =>
										model.variables.forceGet(face).eq(shade)
									)
								)
							)
						);
					}
				}
			}
		}

		return model;
	}
}
