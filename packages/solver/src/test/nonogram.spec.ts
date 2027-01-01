import { expect, it } from 'vitest';
import { NonogramPuzzle } from '../puzzles/nonogram.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(NonogramPuzzle);

it('allows a two-cell column run on a one-column, two-row board', async () => {
	const result = await solve(NonogramPuzzle.fromText('1\n1\n\n2'));
	expect(result.status).toBe('sat');
	if (result.status === 'sat') {
		expect([...result.solution.values()]).toEqual([1, 1]);
	}
});

it('rejects a two-cell column run on a two-column, one-row board', async () => {
	const result = await solve(NonogramPuzzle.fromText('2\n\n2\n1'));
	expect(result.status).toBe('unsat');
});

const colored = '1 1\n2\n\n1\n1\n2\n\nR G\nG\n\nR\nG\nG\n\nR = #D26\nG = green';

it('parses rectangular monochrome clues without treating spaces as cells', () => {
	const puzzle = NonogramPuzzle.fromText('10 1\r\n0\r\n \t\r\n1\r\n0\r\n1');
	expect(puzzle.grid.faceWidth).toBe(3);
	expect(puzzle.grid.faceHeight).toBe(2);
	expect(puzzle.rows).toEqual([
		[
			{ length: 10, colorId: 1 },
			{ length: 1, colorId: 1 },
		],
		[],
	]);
	expect(puzzle.columns[1]).toEqual([]);
});

it('aligns colored clues with a hand-filled rectangular board', () => {
	const puzzle = NonogramPuzzle.fromText(colored);
	const scene = puzzle.renderScene(
		new Map([
			[puzzle.grid.getFace([0, 0]), 1],
			[puzzle.grid.getFace([1, 0]), 0],
			[puzzle.grid.getFace([2, 0]), 2],
			[puzzle.grid.getFace([1, 1]), 2],
			[puzzle.grid.getFace([2, 1]), 2],
		])
	);
	expect(scene.cells).toEqual(
		[-1, 0, 1].flatMap((y) => [-2, -1, 0, 1, 2].map((x) => ({ x, y })))
	);
	expect(puzzle.preview()).toEqual({
		...scene,
		marks: scene.marks.filter((mark) => mark.layer === 'given'),
	});
	expect(
		scene.marks
			.filter((m) => m.kind === 'border')
			.map((m) => [m.x, m.y, m.side])
	).toEqual([
		[-1, 1, 'right'],
		[-1, 3, 'right'],
		[1, -1, 'bottom'],
		[3, -1, 'bottom'],
		[5, -1, 'bottom'],
	]);
	expect(
		scene.marks
			.filter((m) => m.kind === 'number')
			.map((m) => [m.x, m.y, m.value, m.color])
	).toEqual([
		[-3, 1, 1, '#dd2266'],
		[-1, 1, 1, '#008000'],
		[-1, 3, 2, '#008000'],
		[1, -1, 1, '#dd2266'],
		[3, -1, 1, '#008000'],
		[5, -1, 2, '#008000'],
	]);
	expect(
		scene.marks
			.filter((m) => m.kind === 'shade')
			.map((m) => [m.x, m.y, m.color])
	).toEqual([
		[-3, -1, undefined],
		[-1, -1, undefined],
		[1, 1, '#dd2266'],
		[5, 1, '#008000'],
		[3, 3, '#008000'],
		[5, 3, '#008000'],
	]);
});

it.each([
	[colored.replace('R G', 'R'), 'row 1: expected 2 color symbols'],
	[colored.replace('R G', 'X G'), 'row 1: unknown color symbol X'],
	[colored.replace('R G\nG', 'R G'), 'Expected 2 row color lines'],
	[colored.replace('green', 'not-a-color'), 'Invalid palette color'],
	['0 1\n\n1', 'row 1: invalid run length 0'],
	['1\n\n1\n\nR', 'Expected two clue lists'],
])('rejects malformed clue lists: %s', (input, message) => {
	expect(() => NonogramPuzzle.fromText(input)).toThrow(message);
});
