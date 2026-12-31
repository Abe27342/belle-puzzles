import { expect, it } from 'vitest';
import { createConstraintExtensions } from '../lib/index.js';
import { LitsPuzzle } from '../puzzles/lits.js';
import { z3 } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(LitsPuzzle);

it('colors shaded faces by tetromino type and leaves empty faces blank', () => {
	const puzzle = LitsPuzzle.fromText('AAAAAA');
	const context = new z3.Context<string>('lits-scene');
	const solver = new context.Solver();
	const model = puzzle.build(
		createConstraintExtensions(context, solver),
		solver
	);
	const values = [0, 1, 2, 3, 4, 1];
	const scene = model.renderScene!(
		new Map(values.map((value, x) => [puzzle.grid.getFace([x, 0]), value]))
	);
	if (scene.type !== 'square') {
		throw new Error('Expected a square LITS scene');
	}
	const shades = scene.marks.filter((mark) => mark.kind === 'shade');
	expect(shades.map((mark) => mark.x)).toEqual([3, 5, 7, 9, 11]);
	const colors = shades.map((mark) => mark.color);
	expect(colors).not.toContain(undefined);
	expect(new Set(colors.slice(0, 4)).size).toBe(4);
	expect(colors[4]).toBe(colors[0]);
});

it('splits disconnected uses of the same room label', () => {
	const puzzle = LitsPuzzle.fromText('ABBA\nABBA');
	expect(puzzle.partition.rooms.map((room) => room.length)).toEqual([
		2, 4, 2,
	]);
});
