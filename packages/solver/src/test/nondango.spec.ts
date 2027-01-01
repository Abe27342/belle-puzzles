import { expect, it } from 'vitest';
import { NondangoPuzzle } from '../index.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(NondangoPuzzle);

it('shows open circles and room borders before adding black fills', async () => {
	const puzzle = NondangoPuzzle.fromText('AAB\n\no.o');
	const preview = puzzle.preview();
	const result = await solve(puzzle);
	expect.assert(result.status === 'sat' && result.scene);
	expect(preview.marks.filter((mark) => mark.kind === 'circle')).toEqual(
		[1, 5].map((x) => ({
			kind: 'circle',
			fill: 'white',
			layer: 'given',
			x,
			y: 1,
		}))
	);
	expect(preview.marks).toContainEqual({
		kind: 'border',
		side: 'right',
		layer: 'given',
		x: 3,
		y: 1,
	});
	expect(
		result.scene.marks.filter((mark) => mark.layer === 'answer')
	).toEqual(
		[1, 5].map((x) => ({
			kind: 'circle',
			fill: 'black',
			layer: 'answer',
			x,
			y: 1,
		}))
	);
});
