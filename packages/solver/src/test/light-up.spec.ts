import { expect, it } from 'vitest';
import { LightUpPuzzle } from '../puzzles/light-up.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(LightUpPuzzle);

it('keeps walls out of the bulb assignments and renders a zero on its wall', async () => {
	const puzzle = LightUpPuzzle.fromText('.0#');
	const result = await solve(puzzle);
	if (result.status !== 'sat')
		throw new Error('Expected an open-cell assignment');
	const open = puzzle.grid.getFace([0, 0]);
	expect([...result.solution.keys()]).toEqual([open]);
	expect(result.scene?.marks).toEqual(
		expect.arrayContaining([
			{ x: 3, y: 1, layer: 'given', kind: 'shade' },
			{ x: 3, y: 1, layer: 'given', kind: 'number', value: 0 },
			{ x: 5, y: 1, layer: 'given', kind: 'shade' },
		])
	);
});

it('rejects wall counts above four', () => {
	expect(() => LightUpPuzzle.fromText('.5')).toThrow('0-4');
});
