import { FillominoPuzzle } from '../puzzles/fillomino.js';
import { expect, it } from 'vitest';
import { solve, SolverSession } from '../runtime/index.js';
import { puzzleInput, puzzleTypes } from '../catalog.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(FillominoPuzzle, [
	[
		'simple',
		`
15.
.2.
...
`.trim(),
	],
	[
		// https://www.gmpuzzles.com/blog/category/regiondivision/fillomino/
		'complex 1',
		`
........
44.43.77
45.57.37
........
........
45.77.37
65.77.27
........
`.trim(),
	],
	[
		'multidigit cells',
		`
. [10] {10} (10) .
.  .    .    .   .
`.trim(),
	],
]);

it('solves around a missing square without joining regions across a gap', async () => {
	const parser = FillominoPuzzle.registration.inputs[0].parser;
	const input = '8..\n.~.\n...';
	const result = await solve(parser.fromText(input));
	expect.assert(result.status === 'sat' && result.scene);
	expect(result.output).toContain('~');
	expect(
		result.scene.marks.filter((mark) => mark.kind === 'number')
	).toHaveLength(8);
	expect(parser.preview(input)).toEqual({
		...result.scene,
		marks: result.scene.marks.filter((mark) => mark.layer === 'given'),
	});
	expect((await solve(parser.fromText('2~.'))).status).toBe('unsat');
});

it('previews square givens at Cartesian face centers without solution borders', () => {
	expect(
		FillominoPuzzle.registration.inputs[0].parser
			.fromText(
				`.2.
1..`
			)
			.preview()
	).toEqual({
		type: 'square',
		cells: [
			{ x: 0, y: 0 },
			{ x: 1, y: 0 },
			{ x: 2, y: 0 },
			{ x: 0, y: 1 },
			{ x: 1, y: 1 },
			{ x: 2, y: 1 },
		],
		marks: [
			{ kind: 'number', layer: 'given', x: 3, y: 1, value: 2 },
			{ kind: 'number', layer: 'given', x: 1, y: 3, value: 1 },
		],
	});
});

it('reports invalid clues at their original position after a shift and a hole', () => {
	const { parser } = puzzleInput(puzzleTypes.Fillomino, 'hexagonal');
	expect(parser.format?.('|.x')).toBe('| . x');
	expect(() =>
		parser.fromText(`| .
< ~ [x]`)
	).toThrow(/Line 2, column 5: Invalid number "x"/);
});

it.each([
	['hexagonal', 7],
	['triangular', 9],
] as const)(
	'solves the %s example uniquely and previews only givens',
	async (type, count) => {
		const { parser, geometry } = puzzleInput(puzzleTypes.Fillomino, type);
		expect.assert(geometry === type);
		const preview = parser.preview(parser.example);
		expect(preview.marks).toHaveLength(type === 'hexagonal' ? 4 : 3);
		expect(preview.marks.every((mark) => mark.layer === 'given')).toBe(
			true
		);
		if (preview.type !== type) {
			throw new Error(`Expected ${type} preview.`);
		}
		expect(preview.cells).toHaveLength(count);
		expect(preview).not.toHaveProperty('faceWidth');
		expect(preview).not.toHaveProperty('faceHeight');
		const puzzle = parser.fromText(parser.format!(parser.example));
		expect.assert(puzzle instanceof FillominoPuzzle);
		const session = new SolverSession(puzzle);
		const result = await session.nextSolution();
		expect.assert(result.status === 'sat');
		if (result.scene?.type !== type) {
			throw new Error(`Expected ${type} scene.`);
		}
		expect(result.scene.cells).toEqual(preview.cells);
		expect(
			result.scene.marks.filter((mark) => mark.layer === 'given')
		).toEqual(preview.marks);
		expect(
			result.scene.marks.filter((mark) => mark.kind === 'number')
		).toHaveLength(count);
		expect(
			result.scene.marks.filter(
				(mark) => mark.kind === 'cell-border' && mark.layer === 'answer'
			)
		).toHaveLength(type === 'hexagonal' ? 8 : 4);
		expect((await session.nextSolution()).status).toBe('unsat');
	}
);
