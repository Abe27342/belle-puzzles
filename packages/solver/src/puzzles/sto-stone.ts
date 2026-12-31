import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	createFaceValueModel,
	createForceGetMap,
	createPolyominoRooms,
	givenAt,
	parsePolyominoBoard,
	type ContextExtended,
	type FaceValueSolution,
	type GridFace,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

export type StoStonePuzzleProps = PolyominoBoardSpec;

enum Shade {
	White,
	Black,
}

export class StoStonePuzzle extends CartesianGridPuzzle<
	FaceValueSolution<Shade>
> {
	// https://www.nikoli.co.jp/en/puzzles/sto_stone/
	static readonly example = `
AABBCC
ADBBEE
DDFBEE
GDFEEE
GGFFEE
FFFFEE

3.3...
......
2.....
1..4..
......
3.....
`.trim();

	static {
		registerPuzzle({
			name: 'Sto-stone',
			aliases: ['Stostone'],
			instructions:
				'Enter two equally sized grids with an even number of rows, separated by a blank line: room labels first, then at most one stone size per room. Use dots for empty clues.',
			parser: StoStonePuzzle,
		});
	}

	readonly #partition: PolyominoRooms;
	readonly #roomClues = new Map<
		readonly GridFace[],
		{ face: GridFace; value: number }
	>();

	constructor(props: StoStonePuzzleProps) {
		super(props);
		if (this.grid.faceHeight % 2 !== 0) {
			throw new Error('Sto-stone requires an even number of rows');
		}
		this.#partition = createPolyominoRooms(
			this.grid,
			props.polyominoGrid,
			this.output
		);
		for (const { coord, value } of props.givens) {
			const face = this.grid.getFace(coord);
			const room = this.#partition.roomOf(face);
			if (this.#roomClues.has(room)) {
				throw new Error(`Multiple clues for the room at ${coord}`);
			}
			this.#roomClues.set(room, { face, value });
		}
	}

	static fromText(text: string) {
		return new StoStonePuzzle(parsePolyominoBoard(text));
	}

	override buildGraph(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const { Exactly, Implies, Not, And, If, Sum } = context;
		const grid = this.grid;
		const model = createFaceValueModel(context, solver, this, {
			values: [Shade.White, Shade.Black],
			glyphs: { [Shade.White]: '.', [Shade.Black]: '#' },
			scene: {
				tile: (shade) => ({
					kind: shade === Shade.Black ? 'shade' : 'blank',
				}),
				rooms: this.#partition,
				clues: Array.from(this.#roomClues.values(), ({ face, value }) =>
					givenAt(face.center, { kind: 'corner-number', value })
				),
			},
		});

		const isBlack = (face: GridFace) =>
			model.variables.forceGet(face).eq(Shade.Black);
		const { isConnected } = context.graphConstraints(grid);
		for (const room of this.#partition.rooms) {
			const cells = createForceGetMap(
				room.map((face) => [face, model.variables.forceGet(face)])
			);
			solver.add(
				isConnected(
					cells,
					(v) => v.eq(Shade.Black),
					undefined,
					(face) =>
						Array.from(face.neighbors())
							.filter((neighbor) => cells.has(neighbor))
							.map((neighbor) => ({ neighbor }))
				)
			);
			const clue = this.#roomClues.get(room);
			if (clue) {
				solver.add(Exactly(room.map(isBlack), clue.value));
			}
		}

		for (const face of grid.faces()) {
			for (const neighbor of [face.right, face.down]) {
				if (
					neighbor.isInBounds() &&
					!this.#partition.sameRoom(face, neighbor)
				) {
					solver.add(Not(And(isBlack(face), isBlack(neighbor))));
				}
			}
		}

		// In a packed column each cell falls by the number of gaps below it.
		// All cells of a rigid stone must fall by the same amount.
		//
		// Before   gaps   After
		//  A A     3 3     . .
		//  A .     3 2     . .
		//  . .     2 1     . .
		//  . B     1 1     A A
		//  . .     0 0     A B
		//  C C     0 0     C C
		//
		// Read gaps bottom-up, before counting the current cell. Each shaded
		// cell's gaps must equal its room's shared drop, so drop[A] = 3,
		// drop[B] = 1 and drop[C] = 0. If any A cell had a different gap
		// count, no single drop[A] could satisfy all three cells.
		const drop = context.ints(this.#partition.rooms, { name: 'drop' });
		for (const column of grid.faceColumns()) {
			solver.add(Exactly(column.map(isBlack), grid.faceHeight / 2));
			let gaps = context.zero;
			for (let y = column.length - 1; y >= 0; y--) {
				const face = column[y];
				const distance = drop.forceGet(this.#partition.roomOf(face));
				solver.add(Implies(isBlack(face), distance.eq(gaps)));
				gaps = Sum(gaps, If(isBlack(face), 0, 1));
			}
		}
		return model;
	}
}
