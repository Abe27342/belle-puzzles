import { expect, it } from 'vitest';
import { CountryRoadPuzzle } from '../puzzles/country-road.js';
import { createConstraintExtensions } from '../lib/index.js';
import { z3 } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(CountryRoadPuzzle);

it('uses dual vertices for rooms and renders active dual edges between cell centers', () => {
	const puzzle = CountryRoadPuzzle.fromText('AAB\nAAC\n\n.[12].\n...');
	const { grid, partition, roomClues } = puzzle;
	const clue = grid.getVertex([1, 0]);
	const room = partition.roomOf(grid.getVertex([0, 1]));
	expect(room).toHaveLength(4);
	expect(roomClues.get(room)).toEqual({ vertex: clue, value: 12 });

	const context = new z3.Context<string>('country-road-scene');
	const solver = new context.Solver();
	const model = puzzle.build(
		createConstraintExtensions(context, solver),
		solver
	);
	const edge = grid.getEdge(clue, clue.right);
	expect(model.variables.has(edge)).toBe(true);
	const scene = model.renderScene?.(new Map([[edge, 1]]));
	expect(scene).toMatchObject({ faceWidth: 3, faceHeight: 2 });
	expect(scene?.marks).toHaveLength(5);
	expect(scene?.marks).toEqual(
		expect.arrayContaining([
			{ x: 3, y: 1, layer: 'given', kind: 'corner-number', value: 12 },
			{ x: 3, y: 1, layer: 'given', kind: 'border', side: 'right' },
			{ x: 3, y: 3, layer: 'given', kind: 'border', side: 'right' },
			{ x: 5, y: 1, layer: 'given', kind: 'border', side: 'bottom' },
			{ x: 3, y: 1, layer: 'answer', kind: 'path', side: 'right' },
		])
	);
});

it('rejects two counts in the same connected room', () => {
	expect(() => CountryRoadPuzzle.fromText('AA\n\n12')).toThrow(
		'Multiple clues for the room'
	);
});
