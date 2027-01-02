import { registerPuzzle } from '../catalog.js';
import {
	CellValuePuzzle,
	bindRoomBorders,
	createCellValueModel,
	materializeRooms,
	parseRectangle,
	type CellGivens,
	type ContextExtended,
	type GridFace,
	type Solver,
} from '../lib/index.js';
import { addNonTouchingConstraints } from '../lib/grid/non-touching.js';
import { parseDecimalInteger } from '../lib/puzzle-numbers.js';

export class StarBattlePuzzle extends CellValuePuzzle<0 | 1> {
	static readonly example = `
2

EFFFFBBB
EFFFDBBB
EEDDDBBB
EEDDDDAB
EEEEAAAA
CCEHHAGG
CCHHHGGG
CCCHHHGG
`.trim();

	static {
		registerPuzzle({
			name: 'Star Battle',
			instructions:
				'Enter a square grid of room labels. For more than one star per row, column and room, put the star count above the grid, separated by a blank line.',
			parser: StarBattlePuzzle,
		});
	}

	readonly cellGivens: CellGivens;

	constructor(
		readonly rooms: ReturnType<typeof materializeRooms<'square'>>,
		readonly stars: number
	) {
		super(rooms.board);
		this.cellGivens = { rooms: rooms.partition };
		bindRoomBorders(this.grid, rooms.partition, this.output);
	}

	static fromText(text: string) {
		const parts = text.trim().split(/\r?\n[ \t]*\r?\n+/);
		const stars =
			parts.length === 1 ? 1 : parseDecimalInteger(parts.shift()!.trim());
		if (!stars || parts.length !== 1) {
			throw new Error(
				'Expected a positive star count and one room grid.'
			);
		}
		const rooms = materializeRooms(parseRectangle(parts[0], 1));
		const { faceWidth, faceHeight } = rooms.board.graph;
		if (
			faceWidth !== faceHeight ||
			rooms.partition.rooms.length !== faceWidth
		) {
			throw new Error('Star Battle needs an N by N grid with N rooms.');
		}
		return new StarBattlePuzzle(rooms, stars);
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createCellValueModel(context, solver, this, {
			values: [0, 1],
			glyphs: { 0: '.', 1: '★' },
			scene: {
				tile: (value) =>
					value ? { kind: 'label', value: '★' } : { kind: 'blank' },
			},
		});
		const star = (face: GridFace) => model.variables.forceGet(face).eq(1);
		for (const group of [
			...this.grid.faceRows(),
			...this.grid.faceColumns(),
			...this.rooms.partition.rooms,
		]) {
			solver.add(
				this.stars > group.length
					? context.Bool.val(false)
					: context.Exactly(group.map(star), this.stars)
			);
		}
		addNonTouchingConstraints(solver, this.grid.faces(), star);
		return model;
	}
}
