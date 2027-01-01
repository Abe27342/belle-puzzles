import { expect, it } from 'vitest';
import { LightUpPuzzle } from '../puzzles/light-up.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(LightUpPuzzle);

it('assigns zero to walls and renders the zero clue on its wall', async () => {
	const puzzle = LightUpPuzzle.fromText('..0#');
	const result = await solve(puzzle);
	if (result.status !== 'sat') {
		throw new Error('Expected a solution for ..0#');
	}
	expect(
		Array.from(puzzle.board.cells.keys(), (face) =>
			result.solution.get(face)
		)
	).toEqual([1, 0, 0, 0]);
	expect(result.scene?.marks).toEqual(
		expect.arrayContaining([
			{ x: 5, y: 1, layer: 'given', kind: 'shade' },
			{ x: 5, y: 1, layer: 'given', kind: 'number', value: 0 },
			{ x: 7, y: 1, layer: 'given', kind: 'shade' },
		])
	);
});

it('rejects wall counts above four', () => {
	expect(() => LightUpPuzzle.fromText('.5')).toThrow('0-4');
});
