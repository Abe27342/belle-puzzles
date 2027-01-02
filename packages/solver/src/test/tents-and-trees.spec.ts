import { expect, it } from 'vitest';
import { TentsAndTreesPuzzle } from '../puzzles/tents-and-trees.js';
import { SolverSession, solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(TentsAndTreesPuzzle, [
	['omitted counts', '+--+\n|T.|\n+--+'],
]);

it('counts the clockwise and counterclockwise tree matchings as one tent layout', async () => {
	const puzzle = TentsAndTreesPuzzle.fromText(TentsAndTreesPuzzle.example);
	expect(
		puzzle.preview().marks.filter((mark) => mark.kind === 'label')
	).toHaveLength(5);
	const session = new SolverSession(puzzle);
	expect((await session.nextSolution()).status).toBe('sat');
	expect((await session.nextSolution()).status).toBe('unsat');
});

it.each([
	['diagonally touching tents', '11\n+--+\n1|T.|\n1|.T|\n+--+'],
	[
		'two tents requiring the same tree',
		'1010101\n+-------+\n4|.T...T.|\n0|....T.T|\n+-------+',
	],
	['a tree with no neighbors', '+-+\n|T|\n+-+'],
	['adjacent trees pairing with each other', '+--+\n|TT|\n+--+'],
	['a tent without a tree', '+--+\n1|..|\n+--+'],
	['two trees sharing one tent', '+---+\n|T.T|\n+---+'],
])('rejects %s', async (_, input) => {
	expect((await solve(TentsAndTreesPuzzle.fromText(input))).status).toBe(
		'unsat'
	);
});
