import { expect, it } from 'vitest';
import { NonogramPuzzle } from '../puzzles/nonogram.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(NonogramPuzzle);

it('distinguishes a triangle from a hexagon with the same clue counts', () => {
	const lists = Array(3).fill('0\n0\n0\n0').join('\n\n');
	const triangle = NonogramPuzzle.fromTriangular(lists);
	const hexagon = NonogramPuzzle.fromTriangular(`hexagon\n\n${lists}`);
	expect(triangle.lines[0].map((row) => row.length)).toEqual([1, 3, 5, 7]);
	for (const axis of hexagon.lines) {
		expect(axis.map((line) => line.length)).toEqual([5, 7, 7, 5]);
	}
});

it('solves an unequal-sided hexagon of triangles with distinct gutter cells', async () => {
	const puzzle = NonogramPuzzle.fromTriangular(
		'hexagon\n7\n8\n7\n\n5\n6\n6\n5\n\n3\n5\n6\n5\n3'
	);
	const scene = puzzle.preview();
	expect(scene.type).toBe('triangular');
	expect(scene.cells).toHaveLength(22 + 12);
	expect(new Set(scene.cells.map((cell) => JSON.stringify(cell))).size).toBe(
		34
	);
	expect((await solve(puzzle)).status).toBe('sat');
});

it('reads touching colored runs inward across alternating triangles', async () => {
	const puzzle = NonogramPuzzle.fromTriangular(
		'1\n1 2\n\n1\n2 1\n\n1 1 1\n1\n\nR\nR G\n\nR\nG R\n\nR G R\nG\n\nR = red\nG = green'
	);
	const result = await solve(puzzle);
	expect(result.status).toBe('sat');
	if (result.status === 'sat') {
		expect(
			puzzle.lines[0].map((row) =>
				row.map((face) => result.solution.get(face))
			)
		).toEqual([[1], [1, 2, 2]]);
	}
	const scene = puzzle.preview();
	if (scene.type !== 'triangular') {
		throw new Error('Expected triangular gutters');
	}
	expect(
		scene.marks
			.filter((m) => m.kind === 'number')
			.slice(-4, -1)
			.map((m) => [m.at.representative.up, m.color])
	).toEqual([
		[false, '#ff0000'],
		[true, '#008000'],
		[false, '#ff0000'],
	]);
});

it.each(['1\n\n1\n1\n\n1', 'hexagon\n1\n\n1\n\n1', 'hexagon\n1\n\n1\n\n1\n1'])(
	'rejects impossible triangular shapes: %s',
	(text) => {
		expect(() => NonogramPuzzle.fromTriangular(text)).toThrow(
			/equilateral triangle|triangular-grid hexagon/
		);
	}
);

it('orders the three inward families on an unequal-sided hexagon', async () => {
	const puzzle = NonogramPuzzle.fromHexagonal(
		'3\n4\n3\n\n2\n3\n3\n2\n\n2\n3\n3\n2'
	);
	expect(puzzle.lines.map((axis) => axis.map((line) => line.length))).toEqual(
		[
			[3, 4, 3],
			[2, 3, 3, 2],
			[2, 3, 3, 2],
		]
	);
	expect(
		puzzle.lines.map((axis) =>
			axis[1].map(({ address: { x, y } }) => [x, y])
		)
	).toEqual([
		[
			[0, 1],
			[1, 1],
			[2, 1],
			[3, 1],
		],
		[
			[1, 2],
			[1, 1],
			[1, 0],
		],
		[
			[2, 0],
			[1, 1],
			[0, 2],
		],
	]);
	expect((await solve(puzzle)).status).toBe('sat');
});

it('aligns colored run clues outside the board and allows different colors to touch', async () => {
	const text =
		'1 1\n\n1\n1\n\n1\n1\n\nR G\n\nR\nG\n\nR\nG\n\nR = red\nG = green';
	const puzzle = NonogramPuzzle.fromHexagonal(text);
	const scene = puzzle.preview();
	expect(scene.type).toBe('hexagonal');
	if (scene.type === 'hexagonal') {
		expect(new Set(scene.cells.map(({ x, y }) => `${x},${y}`)).size).toBe(
			8
		);
		expect(
			scene.marks
				.filter((m) => m.kind === 'number')
				.map((m) => [m.at.x, m.at.y, m.color])
		).toEqual([
			[-2, 0, '#ff0000'],
			[-1, 0, '#008000'],
			[0, 1, '#ff0000'],
			[1, 1, '#008000'],
			[1, -1, '#ff0000'],
			[2, -1, '#008000'],
		]);
	}
	expect((await solve(puzzle)).status).toBe('sat');
	expect(
		(await solve(NonogramPuzzle.fromHexagonal('1 1\n\n1\n1\n\n1\n1')))
			.status
	).toBe('unsat');
});

it('enforces empty and oversized clues even on a single hexagon', async () => {
	for (const clue of ['0', '2']) {
		expect(
			(await solve(NonogramPuzzle.fromHexagonal(`1\n\n1\n\n${clue}`)))
				.status
		).toBe('unsat');
	}
});

it.each([
	['1\n\n1', 'Expected three clue lists'],
	['1\n1\n\n1\n1\n\n1\n1', 'Cannot form a hexagon'],
	['1\n\n1\n\n1\n1\n1', 'Cannot form a hexagon'],
	[
		'1\n\n1\n\n1\n\nR\n\nR\n\nX\n\nR = red',
		'down-left 1: unknown color symbol X',
	],
])('rejects malformed hexagonal clues: %s', (text, message) => {
	expect(() => NonogramPuzzle.fromHexagonal(text)).toThrow(message);
});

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
	if (scene.type !== 'square') {
		throw new Error('Expected a square scene');
	}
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
