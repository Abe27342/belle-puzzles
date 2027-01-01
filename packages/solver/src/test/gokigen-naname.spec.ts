import { expect, it } from 'vitest';
import { GokigenNanamePuzzle } from '../puzzles/gokigen-naname.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(GokigenNanamePuzzle);

it.each(['...', '.\n.\n.'])(
	'rejects vertex grids without a face: %s',
	(text) => {
		expect(() => GokigenNanamePuzzle.fromText(text)).toThrow(
			/two rows and two columns/
		);
	}
);

it('draws clues at vertices and both solved diagonals from their top endpoints', async () => {
	const result = await solve(GokigenNanamePuzzle.fromText('0..\n..1'));
	if (result.status !== 'sat' || !result.scene) {
		throw new Error('Expected diagram');
	}
	const { faceWidth, faceHeight, marks } = result.scene;
	expect([faceWidth, faceHeight]).toEqual([2, 1]);
	expect(marks).toHaveLength(4);
	expect(marks).toEqual(
		expect.arrayContaining([
			{ kind: 'vertex-number', x: 0, y: 0, layer: 'given', value: 0 },
			{ kind: 'vertex-number', x: 4, y: 2, layer: 'given', value: 1 },
			{
				kind: 'vertex-line',
				x: 2,
				y: 0,
				layer: 'answer',
				direction: 'down-left',
			},
			{
				kind: 'vertex-line',
				x: 2,
				y: 0,
				layer: 'answer',
				direction: 'down-right',
			},
		])
	);
});
