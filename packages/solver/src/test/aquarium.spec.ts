import { expect, it } from 'vitest';
import { AquariumPuzzle } from '../puzzles/aquarium.js';
import { SolverSession, solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(AquariumPuzzle, [
	['partially filled', '+--+\n0|AA|\n2|AA|\n+--+'],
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
	['water above air', '+-+\n1|A|\n0|A|\n+-+'],
	['different levels in joined arms', '211\n+---+\n1|ABA|\n3|AAA|\n+---+'],
])('rejects %s', async (_, input) => {
	expect((await solve(AquariumPuzzle.fromText(input))).status).toBe('unsat');
});

it('parses bracketed counts and rejects out-of-range counts', () => {
	expect(
		AquariumPuzzle.preview('+----------+\n[10]|AAAAAAAAAA|\n+----------+')
			.marks
	).toContainEqual({
		kind: 'number',
		layer: 'given',
		x: -1,
		y: 1,
		value: 10,
	});
	for (const input of [
		'2\n+-+\n|A|\n+-+',
		'+-+\n|A|1\n+-+',
		'+-+\n|A|\n+-+\n1',
	]) {
		expect(() => AquariumPuzzle.fromText(input)).toThrow(/outside count/);
	}
});
