import { expect, it } from 'vitest';
import { createConstraintExtensions } from '../lib/index.js';
import { KinKonKanPuzzle, Mirror } from '../puzzles/kin-kon-kan.js';
import { solve, z3 } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(KinKonKanPuzzle, [
	[
		'Double mirror hit',
		`
    +---+
    |FFG|
[A5]|FHI|
    |FFF|
    +---+
    .[A5].
`,
	],
]);

const input = '[A0].\n+--+\nB|LL|A\n.|RR|B\n+--+\n..';

it.each([
	['+--+\nA|LL|\n+--+\n.A', '..\n+--+\nA|LL|.\n+--+\n.A'],
	['.A\n+--+\n|LL|A\n+--+', '.A\n+--+\n.|LL|A\n+--+\n..'],
	['+--+\nA|LL|A\n+--+', '..\n+--+\nA|LL|A\n+--+\n..'],
])(
	'treats omitted gutters as empty without shifting clues: %s',
	(text, explicit) => {
		expect(KinKonKanPuzzle.fromText(text).renderScene(new Map())).toEqual(
			KinKonKanPuzzle.fromText(explicit).renderScene(new Map())
		);
	}
);

it('parses only the framed interior as a polyomino grid', () => {
	const puzzle = KinKonKanPuzzle.fromText(
		input.replace('LL', '[left] [left]').replace(/\n/g, '\r\n')
	);
	const { grid, partition } = puzzle;
	expect(partition.roomOf(grid.getFace([0, 0]))).toEqual([
		grid.getFace([0, 0]),
		grid.getFace([1, 0]),
	]);
	expect(partition.rooms).toHaveLength(2);
});

it('gives each pair independent indicators but keys solutions only on mirrors', async () => {
	const puzzle = KinKonKanPuzzle.fromText(
		'[A0].\n+--+\n|LL|B\n|RR|B\n+--+\nA.'
	);
	const context = new z3.Context<string>('kin-kon-kan');
	const solver = new context.Solver();
	const model = puzzle.buildModel(
		createConstraintExtensions(context, solver),
		solver
	);
	const [a, b] = puzzle.pairs;
	expect(a.reflections).toBe(0);
	expect(b.reflections).toBeUndefined();
	const edge = puzzle.grid.getFace([1, 0]).namedEdges.bottom;
	for (const [pair, value] of [
		[a, false],
		[b, true],
	] as const) {
		const indicators = model.beams.get(pair);
		if (!indicators) {
			throw new Error('Missing beam');
		}
		solver.add(indicators.forceGet(edge).eq(value));
	}
	expect(await solver.check()).toBe('sat');
	expect([...model.keyAssignments]).toEqual([...model.variables.values()]);
	expect(model.variables.size).toBe(4);
});

it('counts a corner reflection between two gutter endpoints without an interior edge', async () => {
	const puzzle = KinKonKanPuzzle.fromText('[A1]\n+-+\nA|L|\n+-+');
	const result = await solve(puzzle);
	expect(result.status).toBe('sat');
	if (result.status === 'sat') {
		expect(result.solution.get(puzzle.grid.getFace([0, 0]))).toBe(
			Mirror.Slash
		);
	}
});

it('distinguishes a five-bounce revisit from a disconnected four-bounce cycle touching the same mirror', async () => {
	const puzzle = KinKonKanPuzzle.fromText(`
[A5].
 +--+
A|ab|
 |cd|
 +--+`);
	const context = new z3.Context<string>('optical-connectivity');
	const solver = new context.Solver();
	const model = puzzle.buildModel(
		createConstraintExtensions(context, solver),
		solver
	);
	const corner = model.variables.forceGet(puzzle.grid.getFace([0, 0]));
	// Both routes use all four edges at the corner. Only backslash takes the beam around the board.
	expect(await solver.check(corner.eq(Mirror.Backslash))).toBe('sat');
	expect(await solver.check(corner.eq(Mirror.Slash))).toBe('unsat');
});

it('draws mirrors on the board, and prints each endpoint as entered in its gutter', () => {
	const puzzle = KinKonKanPuzzle.fromText(
		'[A12].\n+--+\nB|LL|A\n.|RR|.\n+--+\n.B'
	);
	const scene = puzzle.renderScene(
		new Map([
			[puzzle.grid.getFace([0, 0]), Mirror.Slash],
			[puzzle.grid.getFace([1, 1]), Mirror.Backslash],
		])
	);
	expect([scene.faceWidth, scene.faceHeight]).toEqual([4, 4]);
	expect(
		scene.marks
			.filter((m) => m.kind === 'label')
			.map((m) => [m.x, m.y, m.value])
	).toEqual([
		[3, 1, 'A12'],
		[7, 3, 'A'],
		[1, 3, 'B'],
		[5, 7, 'B'],
	]);
	expect(scene.marks.filter((m) => m.layer === 'answer')).toEqual([
		{
			kind: 'vertex-line',
			layer: 'answer',
			x: 4,
			y: 2,
			direction: 'down-left',
		},
		{
			kind: 'vertex-line',
			layer: 'answer',
			x: 4,
			y: 4,
			direction: 'down-right',
		},
	]);
});

it.each([
	[input.replace('[A0]', '.'), 'two endpoints for A'],
	[input.replace('LL|A', 'LL|[A1]'), 'Conflicting reflection counts for A'],
	[input.replace('+--+', '+--.'), 'matching +---+ frame'],
	[input.replace('B|LL', 'B-LL'), '|room labels|'],
	[input.replace('[A0].', '[A0]..'), 'Expected 2 gutter cells'],
	[
		input
			.replaceAll('+--+', '+-+')
			.replace('[A0].', '[A0]')
			.replace(/\.\.$/, '.'),
		'Frame width must match',
	],
])('rejects invalid gutter input %s', (text, message) => {
	expect(() => KinKonKanPuzzle.fromText(text)).toThrow(message);
});
