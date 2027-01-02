import { registerPuzzle } from '../catalog.js';
import {
	bindRoomBorders,
	createCellValueModel,
	partitionRooms,
	type CellGivens,
	type ContextExtended,
	type GridFace,
	type Solver,
} from '../lib/index.js';
import {
	OutsideCountPuzzle,
	outsideCountInstructions,
	parseOutsideCounts,
} from '../lib/grid/outside-counts.js';

export class AquariumPuzzle extends OutsideCountPuzzle {
	static readonly example = `
.33222
2AABBB
2AACCB
3DDCCB
5DEEEE
`.trim();

	static {
		registerPuzzle({
			name: 'Aquarium',
			instructions: `Enter a grid of aquarium labels. ${outsideCountInstructions}`,
			parser: AquariumPuzzle,
		});
	}

	readonly cellGivens: CellGivens;
	readonly #rooms;

	constructor(input: ReturnType<typeof parseOutsideCounts>) {
		super(input);
		this.#rooms = partitionRooms(
			this.board,
			(face) => input.cells.get(face)!
		);
		this.cellGivens = { rooms: this.#rooms };
		bindRoomBorders(this.grid, this.#rooms, this.output);
	}

	static fromText(text: string) {
		return new AquariumPuzzle(parseOutsideCounts(text));
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createCellValueModel(context, solver, this, {
			values: [0, 1],
			glyphs: { 0: '.', 1: '#' },
		});
		const water = (face: GridFace) => model.variables.forceGet(face);
		this.countLines(context, solver, (face) => water(face).eq(1));
		// Rooms are in row-major order, including separate arms at the same depth.
		for (const room of this.#rooms.rooms) {
			for (let i = 1; i < room.length; i++) {
				const above = room[i - 1];
				const below = room[i];
				solver.add(
					above.address.y === below.address.y
						? water(above).eq(water(below))
						: water(above).le(water(below))
				);
			}
		}
		return {
			...model,
			renderScene: this.renderWithCounts((value) =>
				value ? { kind: 'shade' } : { kind: 'blank' }
			),
		};
	}
}
