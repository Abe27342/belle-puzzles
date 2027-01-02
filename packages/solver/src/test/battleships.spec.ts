import { expect, it } from 'vitest';
import { BattleshipsPuzzle } from '../puzzles/battleships.js';
import { SolverSession, solve } from '../runtime/index.js';
import {
	describeSuiteFromTestData,
	testUniqueExamples,
	testInventoryErrors,
} from './utils.js';

describeSuiteFromTestData(BattleshipsPuzzle);

testUniqueExamples(BattleshipsPuzzle);

it.each(['11\n+--+\n1|X.|\n1|.X|\n+--+', '11\n+--+\n2|XX|\n+--+'])(
	'forbids submarine contact: %s',
	async (grid) => {
		expect(
			(await solve(BattleshipsPuzzle.fromText(`Fleet: 1 1\n${grid}`)))
				.status
		).toBe('unsat');
	}
);

it.each([
	['<M>', 'sat'],
	['>M<', 'unsat'],
	['<W>', 'unsat'],
	['<O>', 'unsat'],
])('checks ship clues %s', async (row, status) => {
	expect(
		(
			await solve(
				BattleshipsPuzzle.fromText(
					`Fleet: 3\n111\n+---+\n3|${row}|\n+---+`
				)
			)
		).status
	).toBe(status);
});

testInventoryErrors(BattleshipsPuzzle, [
	['Fleet: 1\t22', '+--+\n|..|\n+--+', '22', 'Invalid ship length'],
]);

it('counts fleet cells in both directions', async () => {
	for (const grid of [
		'101\n+---+\n1|...|\n+---+',
		'110\n+---+\n2|...|\n+---+',
	]) {
		const puzzle = BattleshipsPuzzle.fromText(`Fleet: 1 1\n${grid}`);
		expect((await solve(puzzle)).status).toBe('unsat');
	}
});

it(
	'solves the standard ten-ship fleet without permuting equal ships',
	{ timeout: 30000 },
	async () => {
		const puzzle = BattleshipsPuzzle.fromText(`
  1432113203
 +----------+
4|<.........|
2|.........O|
1|......M...|
2|..........|
2|.M........|
3|...<......|
1|.......^..|
2|..........|
1|..v.......|
2|.....O....|
 +----------+`);
		const session = new SolverSession(puzzle);
		const first = await session.nextSolution();
		expect.assert(first.status === 'sat');
		expect(first.output.trim()).toBe(`####......
......#..#
......#...
.#....#...
.#.......#
.#.##.....
.......#..
..#....#..
..#.......
.....#...#`);
		expect((await session.nextSolution()).status).toBe('unsat');
	}
);
