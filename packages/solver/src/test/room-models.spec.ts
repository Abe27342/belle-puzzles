import { expect, it } from 'vitest';
import { withRoomTextOutput } from '../lib/grid/board-output.js';
import { parseGrid } from '../lib/grid/parser.js';
import {
	RoomNumberPuzzle,
	RoomShadingPuzzle,
} from '../lib/grid/room-models.js';
import { materializeRoomBoard } from '../lib/polyomino-rooms.js';
import { SolverSession } from '../runtime/index.js';

function rooms(text: string) {
	return materializeRoomBoard(parseGrid(text, 'square', 2));
}

it('rejects duplicate room counts before modeling', () => {
	expect(() => new RoomShadingPuzzle(rooms('AA\n\n01'))).toThrow(
		'Multiple clues for the room'
	);
});

it.each([false, true])(
	'applies room counts only when added: %s',
	async (apply) => {
		const puzzle = new RoomShadingPuzzle(rooms('AAB\n\n.2.'));
		const session = new SolverSession({
			build(context, solver) {
				const model = puzzle.createModel(context, solver);
				const counts = puzzle.roomCountConstraints(context, model);
				if (apply) {
					solver.add(counts);
				}
				return withRoomTextOutput(puzzle.rooms, model);
			},
		});
		// Without counts every cell is free; with counts only B is free.
		for (let i = 0; i < (apply ? 2 : 8); i++) {
			expect((await session.nextSolution()).status).toBe('sat');
		}
		expect((await session.nextSolution()).status).toBe('unsat');
	}
);

it.each([false, true])(
	'applies local bounds and distinctness only when added: %s',
	async (apply) => {
		const puzzle = new RoomNumberPuzzle(rooms('AAB\n\n2..'));
		const session = new SolverSession({
			build(context, solver) {
				const model = puzzle.createModel(context, solver);
				const permutations = puzzle.roomPermutationConstraints(
					context,
					model
				);
				if (apply) {
					solver.add(permutations);
				}
				return withRoomTextOutput(puzzle.rooms, model);
			},
		});
		const solutions = new Set<string>();
		for (let i = 0; i < (apply ? 1 : 4); i++) {
			const result = await session.nextSolution();
			if (result.status !== 'sat') {
				throw new Error('Expected a room assignment');
			}
			solutions.add(Array.from(result.solution.values()).join(''));
		}
		expect(solutions).toEqual(
			new Set(apply ? ['211'] : ['211', '212', '221', '222'])
		);
		expect((await session.nextSolution()).status).toBe('unsat');
	}
);
