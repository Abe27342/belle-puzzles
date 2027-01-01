import { registerPuzzle } from '../catalog.js';
import {
	CellValuePuzzle,
	createCellValueModel,
	bindRoomBorders,
	Direction,
	parseRoomClues,
	type ContextExtended,
	type CellGivens,
	type GridFace,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

enum Shade {
	White,
	Black,
}

export class NondangoPuzzle extends CellValuePuzzle<Shade> {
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
	readonly cellGivens: CellGivens;

	constructor(props: PolyominoBoardSpec<void>) {
		super(props.board);
		this.#partition = props.partition;
		bindRoomBorders(this.grid, this.#partition, this.output);
		this.#circles = new Set(props.givens.keys());
		this.cellGivens = {
			rooms: this.#partition,
			clues: new Map(
				Array.from(this.#circles, (face) => [
					face,
					[{ kind: 'circle', fill: 'white' }],
				])
			),
		};
	}

	public static fromText(text: string) {
		return new NondangoPuzzle(
			parseRoomClues(text, (mark, coord) => {
				if (mark !== 'o' && mark !== 'O') {
					throw new Error(`Invalid circle mark at ${coord}: ${mark}`);
				}
			})
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const { Exactly, Not, And } = context;
		const model = createCellValueModel(context, solver, this, {
			faces: this.#circles,
			values: [Shade.White, Shade.Black],
			glyphs: { [Shade.White]: '○', [Shade.Black]: '●' },
			scene: {
				tile: (shade) =>
					shade === Shade.Black
						? { kind: 'circle', fill: 'black' }
						: { kind: 'blank' },
			},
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
