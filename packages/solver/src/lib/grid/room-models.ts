import type { Solver } from 'z3-solver';
import { roomCounts, type RoomBoard } from '../polyomino-rooms.js';
import type { ContextExtended } from '../puzzle.js';
import { cornerClues, renderCellGivens } from '../scene/value-scene.js';
import { createCellValueModel } from './cell-value-model.js';
import { createShadingModel } from './shading.js';

/**
 * Validates at most one count per room and previews it at its original face.
 * Construction asserts nothing. Model creation enforces only binary shading;
 * callers must add room counts, connectivity and any adjacency or run rules.
 */
export class RoomShadingPuzzle {
	readonly roomClues: ReturnType<typeof roomCounts>;

	constructor(readonly rooms: RoomBoard) {
		this.roomClues = roomCounts(rooms);
	}

	get board() {
		return this.rooms.board;
	}

	get cellGivens() {
		return {
			rooms: this.rooms.partition,
			clues: cornerClues(this.roomClues.values()),
		};
	}

	preview() {
		return renderCellGivens(this.board, this.cellGivens);
	}

	/**
	 * Asserts only White (0) or Black (1) per present face. Corner clues do
	 * not fix colors. Add roomCountConstraints and all global and puzzle rules.
	 */
	createModel(context: ContextExtended<string>, solver: Solver<string>) {
		return createShadingModel(context, solver, this);
	}

	/** Returns, without asserting, exact black counts for clued rooms only. */
	roomCountConstraints(
		context: ContextExtended<string>,
		{ isBlack }: ReturnType<RoomShadingPuzzle['createModel']>
	) {
		const constraints = [];
		for (const [room, { value }] of this.roomClues) {
			constraints.push(context.Exactly(room.map(isBlack), value));
		}
		return context.All(constraints);
	}
}

/**
 * Previews room borders and numeric givens without asserting constraints.
 * Model creation enforces only the board-wide domain and fixed givens;
 * callers must add room permutations and any cross-room rules.
 */
export class RoomNumberPuzzle {
	constructor(readonly rooms: RoomBoard) {}

	get board() {
		return this.rooms.board;
	}

	get cellGivens() {
		return { givens: this.rooms.givens, rooms: this.rooms.partition };
	}

	preview() {
		return renderCellGivens(this.board, this.cellGivens);
	}

	/**
	 * Asserts only 1..largest room size per present face and equality to
	 * each given. Add roomPermutationConstraints for local bounds and
	 * distinctness, then add any adjacency or spacing rules separately.
	 */
	createModel(context: ContextExtended<string>, solver: Solver<string>) {
		const { partition, givens } = this.rooms;
		const largest = partition.rooms.reduce(
			(max, room) => Math.max(max, room.length),
			0
		);
		return createCellValueModel(context, solver, this, {
			fixedValues: givens,
			values: Array.from({ length: largest }, (_, i) => i + 1),
		});
	}

	/** Returns, without asserting, distinctness and the size bound for each room. */
	roomPermutationConstraints(
		context: ContextExtended<string>,
		{ variables }: ReturnType<RoomNumberPuzzle['createModel']>
	) {
		const constraints = [];
		for (const room of this.rooms.partition.rooms) {
			const values = room.map((face) => variables.forceGet(face));
			constraints.push(context.Distinct(...values));
			for (const value of values) {
				constraints.push(value.le(room.length));
			}
		}
		return context.All(constraints);
	}
}
