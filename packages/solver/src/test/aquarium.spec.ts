import { expect, it } from 'vitest';
import { AquariumPuzzle } from '../puzzles/aquarium.js';
import { SolverSession, solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(AquariumPuzzle, [
	['partially filled', '...\n0AA\n2AA'],
]);

it('has a unique solution and renders both count gutters outside the board', async () => {
	const puzzle = AquariumPuzzle.fromText(AquariumPuzzle.example);
	const preview = puzzle.preview();
	expect(preview.cells).toHaveLength(30);
	expect(preview.marks).toContainEqual({
		kind: 'number',
		layer: 'given',
		x: -1,
		y: 1,
		value: 2,
	});
	expect(preview.marks).toContainEqual({
		kind: 'number',
		layer: 'given',
		x: 1,
		y: -1,
		value: 3,
	});
	const session = new SolverSession(puzzle);
	expect((await session.nextSolution()).status).toBe('sat');
	expect((await session.nextSolution()).status).toBe('unsat');
});

it.each([
	['water above air', '..\n1A\n0A'],
	['different levels in joined arms', '.211\n1ABA\n3AAA'],
])('rejects %s', async (_, input) => {
	expect((await solve(AquariumPuzzle.fromText(input))).status).toBe('unsat');
});

it('parses bracketed counts and rejects out-of-range counts', () => {
	expect(
		AquariumPuzzle.preview('...........\n[10]AAAAAAAAAA').marks
	).toContainEqual({
		kind: 'number',
		layer: 'given',
		x: -1,
		y: 1,
		value: 10,
	});
	expect(() => AquariumPuzzle.fromText('.2\n.A')).toThrow(/outside count/);
});
