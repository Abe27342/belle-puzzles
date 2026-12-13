import { expect, it } from 'vitest';
import {
	CartesianGridGraph,
	ShakashakaPuzzle,
	SudokuPuzzle,
} from '../index.js';
import { createFaceSceneRenderer } from '../lib/scene/face-scene.js';
import { solve } from '../runtime/index.js';

it('draws the complete given instead of the solved tile for that face', () => {
	const grid = new CartesianGridGraph({ faceWidth: 1, faceHeight: 1 });
	const face = grid.getFace([0, 0]);
	const render = createFaceSceneRenderer(grid, {
		tile: () => ({ kind: 'triangle', corner: 'NW' }),
		givens: new Map([
			[face, [{ kind: 'shade' }, { kind: 'number', value: 0 }]],
		]),
	});
	expect(render(new Map([[face, 1]])).marks).toEqual([
		{ x: 1, y: 1, kind: 'shade', layer: 'given' },
		{ x: 1, y: 1, kind: 'number', value: 0, layer: 'given' },
	]);
});

it('draws Sudoku givens, answers and the shared edges separating its nine rooms', async () => {
	const result = await solve(SudokuPuzzle.fromText(SudokuPuzzle.example));
	if (result.status !== 'sat' || !result.scene) {
		throw new Error('Expected Sudoku diagram');
	}
	const { faceWidth, faceHeight, marks } = structuredClone(result.scene);
	expect([faceWidth, faceHeight]).toEqual([9, 9]);
	expect(marks.filter((mark) => mark.kind === 'number')).toHaveLength(81);
	expect(marks).toContainEqual({
		kind: 'number',
		x: 1,
		y: 1,
		layer: 'given',
		value: 5,
	});
	expect(marks).toContainEqual({
		kind: 'number',
		x: 5,
		y: 1,
		layer: 'answer',
		value: 4,
	});
	const borders = marks.filter((mark) => mark.kind === 'border');
	expect(borders).toHaveLength(36);
	expect(
		borders.every((b) => [5, 11].includes(b.side === 'right' ? b.x : b.y))
	).toBe(true);
});

it('preserves Shakashaka clue overlays and all four shaded triangle corners', async () => {
	const result = await solve(
		ShakashakaPuzzle.fromText(ShakashakaPuzzle.example)
	);
	if (result.status !== 'sat' || !result.scene) {
		throw new Error('Expected Shakashaka diagram');
	}
	const { marks } = result.scene;
	expect(marks).toContainEqual({ kind: 'shade', x: 3, y: 5, layer: 'given' });
	expect(marks).toContainEqual({
		kind: 'number',
		x: 3,
		y: 5,
		layer: 'given',
		value: 1,
	});
	for (const [x, y, corner] of [
		[3, 1, 'NW'],
		[5, 1, 'NE'],
		[3, 3, 'SW'],
		[5, 3, 'SE'],
	] as const) {
		expect(marks).toContainEqual({
			kind: 'triangle',
			x,
			y,
			corner,
			layer: 'answer',
		});
	}
});
