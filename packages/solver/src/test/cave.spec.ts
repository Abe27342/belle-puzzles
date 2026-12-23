import { expect, it } from 'vitest';
import { puzzleTypes } from '../index.js';
import { CavePuzzle } from '../puzzles/cave.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(CavePuzzle);

it.each(['Bag', 'Corral'])(
	'%s draws the cave boundary instead of shading the exterior',
	async (name) => {
		const definition = puzzleTypes[name];
		if (definition.gridFormat === 'plain-text') {
			throw new Error('Expected a grid puzzle');
		}
		const result = await solve(definition.parser.fromText('.1.'));
		if (result.status !== 'sat' || !result.scene) {
			throw new Error('Expected diagram');
		}
		const { marks } = result.scene;
		expect(marks).toHaveLength(5);
		expect(marks).toContainEqual({
			kind: 'number',
			x: 3,
			y: 1,
			value: 1,
			layer: 'given',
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
				direction,
				layer: 'answer',
			});
		}
	}
);
