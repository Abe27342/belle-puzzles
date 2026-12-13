import { expect, it } from 'vitest';
import { SlitherlinkPuzzle } from '../puzzles/slitherlink.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(SlitherlinkPuzzle);

it('draws only the active loop edges, including edges on the frame', async () => {
	const result = await solve(SlitherlinkPuzzle.fromText('.4'));
	if (result.status !== 'sat' || !result.scene) {
		throw new Error('Expected diagram');
	}
	const { faceWidth, faceHeight, marks } = result.scene;
	expect([faceWidth, faceHeight]).toEqual([2, 1]);
	expect(marks).toHaveLength(5);
	expect(marks).toContainEqual({
		kind: 'number',
		x: 3,
		y: 1,
		layer: 'given',
		value: 4,
	});
	for (const [x, y, direction] of [
		[2, 0, 'right'],
		[2, 2, 'right'],
		[2, 0, 'down'],
		[4, 0, 'down'],
	] as const) {
		expect(marks).toContainEqual({
			kind: 'vertex-line',
			x,
			y,
			layer: 'answer',
			direction,
		});
	}
});
