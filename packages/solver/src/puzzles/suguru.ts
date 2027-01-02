import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import {
	createCellValueModel,
	materializeRoomBoard,
	renderCellGivens,
	withRoomTextOutput,
	type ContextExtended,
	type RoomBoard,
	type Solver,
} from '../lib/index.js';

export class SuguruPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Suguru',
		aliases: ['Tectonic'],
		instructions:
			'Enter room labels, a blank line, then known numbers with dots for unknowns. Fill each room of size n with 1 through n. Equal numbers cannot touch, even at corners.',
		parser: SuguruPuzzle,
		layerCount: 2,
		grids: {
			square: {
				example: `AABB
AABB
CCDD
CCDD

12..
3...
..1.
...4`,
			},
			hexagonal: {
				example: ` | A A A
< B B B

 | 1 . 3
< . . .`,
			},
			triangular: {
				example: `* - * - *
A A A B B

* - * - *
1 . . . 2`,
			},
		},
	});

	constructor(readonly rooms: RoomBoard) {}

	static fromGrid(document: GridDocument) {
		return new SuguruPuzzle(materializeRoomBoard(document));
	}

	static fromText(text: string) {
		return this.fromGrid(parseGrid(text, 'square', 2));
	}

	get board() {
		return this.rooms.board;
	}

	get cellGivens() {
		return { givens: this.rooms.givens, rooms: this.rooms.partition };
	}

	preview() {
		return renderCellGivens(this.board, this.cellGivens);
	}

	build(context: ContextExtended<string>, solver: Solver<string>) {
		const { partition, givens } = this.rooms;
		const largest = Math.max(...partition.rooms.map((room) => room.length));
		const model = createCellValueModel(context, solver, this, {
			fixedValues: givens,
			values: Array.from({ length: largest }, (_, i) => i + 1),
		});
		for (const room of partition.rooms) {
			solver.add(
				context.Distinct(
					...room.map((face) => model.variables.forceGet(face))
				)
			);
			for (const face of room) {
				solver.add(model.variables.forceGet(face).le(room.length));
			}
		}
		for (const [a, b] of this.board.graph.adjacentFacePairs('vertex')) {
			if (!partition.sameRoom(a, b)) {
				solver.add(
					model.variables.forceGet(a).neq(model.variables.forceGet(b))
				);
			}
		}
		return withRoomTextOutput(this.rooms, model);
	}
}
