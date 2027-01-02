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
  33222
 +-----+
2|AABBB|
2|AACCB|
3|DDCCB|
5|DEEEE|
 +-----+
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
			(face) => input.board.cells.get(face)![0].value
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
		this.addCountLineConstraints(context, solver, (face) =>
			water(face).eq(1)
		);
		for (const room of this.#rooms.rooms) {
			// Separate arms at the same depth share a water level.
			const byDepth = [...room].sort((a, b) => a.address.y - b.address.y);
			for (let i = 1; i < byDepth.length; i++) {
				const above = byDepth[i - 1];
				const below = byDepth[i];
				solver.add(
					above.address.y === below.address.y
						? water(above).eq(water(below))
						: water(above).le(water(below))
				);
			}
		}
		return {
			...model,
			renderScene: this.createCountSceneRenderer((value) =>
				value ? { kind: 'shade' } : { kind: 'blank' }
			),
		};
	}
}
