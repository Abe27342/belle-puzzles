import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import {
	createCellValueModel,
	materializeRoomBoard,
	renderCellGivens,
	sightLines,
	withRoomTextOutput,
	type ContextExtended,
	type RoomBoard,
	type Solver,
} from '../lib/index.js';

export class RippleEffectPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Ripple Effect',
		instructions:
			'Enter two matching grids separated by a blank line: room labels first, then known numbers. Use dots for unknown numbers.',
		parser: RippleEffectPuzzle,
		layerCount: 2,
		grids: {
			square: {
				// https://en.wikipedia.org/wiki/Ripple_Effect_(puzzle)
				example: `AABBAAAAA
ACDBBCBBA
ACCCBCBBB
BBBCAAABA
ACDDAABCC
DCDDBBBCC
DDCCAACCA
BBBBAABAA
AAAABBBAA

........2
.........
.........
.........
....5....
.........
.........
.........
4........`,
			},
			hexagonal: {
				example: ` | A B C
< A B C D
 > B C C

 | 2 . 3
< 1 . . .
 > . 1 .`,
			},
			triangular: {
				example: `* - * - *
A A A A B
C C C B B
D C B B E

* - * - *
. . . 4 1
4 . . . .
. 3 . . .`,
			},
		},
	});

	constructor(readonly rooms: RoomBoard) {}

	static fromGrid(document: GridDocument) {
		return new RippleEffectPuzzle(materializeRoomBoard(document));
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
		const { variables } = model;

		// Each room of size n contains each number from 1 through n once.
		for (const room of partition.rooms) {
			const values = room.map((face) => variables.forceGet(face));
			solver.add(context.Distinct(...values));
			for (const value of values) {
				solver.add(value.le(room.length));
			}
		}

		// Equal numbers n need at least n intervening cells on the line.
		for (const line of sightLines(this.board).axes.flat()) {
			for (const [i, face] of line.entries()) {
				const value = variables.forceGet(face);
				const limit = Math.min(
					line.length - 1,
					i + partition.roomOf(face).length
				);
				for (let j = i + 1; j <= limit; j++) {
					if (!partition.sameRoom(face, line[j])) {
						solver.add(
							context.Implies(
								value.eq(variables.forceGet(line[j])),
								value.lt(j - i)
							)
						);
					}
				}
			}
		}
		return withRoomTextOutput(this.rooms, model);
	}
}
