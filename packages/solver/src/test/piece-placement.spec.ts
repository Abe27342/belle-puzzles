import { expect, it } from 'vitest';
import { ParseError } from '../lib/parsing/parse-error.js';
import { BattleshipsPuzzle } from '../puzzles/battleships.js';
import { DominosaPuzzle } from '../puzzles/dominosa.js';
import { StatueParkPuzzle } from '../puzzles/statue-park.js';
import { SolverSession, solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(DominosaPuzzle);
describeSuiteFromTestData(BattleshipsPuzzle);
describeSuiteFromTestData(StatueParkPuzzle);

for (const parser of [DominosaPuzzle, BattleshipsPuzzle, StatueParkPuzzle]) {
	it(`has a unique ${parser.name} example`, async () => {
		const session = new SolverSession<unknown>(
			parser.fromText(parser.example)
		);
		expect((await session.nextSolution()).status).toBe('sat');
		expect((await session.nextSolution()).status).toBe('unsat');
	});
}

it('distinguishes different domino borders but not swapped copies', async () => {
	const session = new SolverSession(
		DominosaPuzzle.fromText('Dominoes: 1-0 0-1\n01\n10')
	);
	for (const status of ['sat', 'sat', 'unsat']) {
		expect((await session.nextSolution()).status).toBe(status);
	}
});

it('requires exactly the listed pairs', async () => {
	expect(
		(await solve(DominosaPuzzle.fromText('Dominoes: 0-0 1-1\n0101'))).status
	).toBe('unsat');
});

it.each(['11\n+--+\n1|X.|\n1|.X|\n+--+', '11\n+--+\n2|XX|\n+--+'])(
	'forbids submarine contact: %s',
	async (grid) => {
		expect(
			(await solve(BattleshipsPuzzle.fromText(`Fleet: 1 1\n${grid}`)))
				.status
		).toBe('unsat');
	}
);

it.each([
	['<M>', 'sat'],
	['>M<', 'unsat'],
	['<W>', 'unsat'],
	['<O>', 'unsat'],
])('checks ship clues %s', async (row, status) => {
	expect(
		(
			await solve(
				BattleshipsPuzzle.fromText(
					`Fleet: 3\n111\n+---+\n3|${row}|\n+---+`
				)
			)
		).status
	).toBe(status);
});

it('allows diagonal contact without permuting identical statues', async () => {
	const session = new SolverSession(
		StatueParkPuzzle.fromText('Pieces: # #\nB..\n.B.\n...')
	);
	expect((await session.nextSolution()).status).toBe('sat');
	expect((await session.nextSolution()).status).toBe('unsat');
});

it.each(['BB.\n...\n...', 'B.\n.B'])(
	'forbids statue contact or disconnected white cells: %s',
	async (grid) => {
		expect(
			(await solve(StatueParkPuzzle.fromText(`Pieces: # #\n${grid}`)))
				.status
		).toBe('unsat');
	}
);

it.each([
	[StatueParkPuzzle, 'Pieces: L #.#', '...', '#.#', 'connected'],
	[StatueParkPuzzle, 'Pieces: O ##/#', '...', '##/#', 'Invalid piece'],
	[DominosaPuzzle, 'Dominoes: 0-1 1-x', '0111', '1-x', 'Invalid domino'],
	[
		BattleshipsPuzzle,
		'Fleet: 1\t22',
		'+--+\n|..|\n+--+',
		'22',
		'Invalid ship length',
	],
] as const)(
	'locates invalid inventory entries in %s: %s',
	(parser, header, grid, token, reason) => {
		const source = `\r\n  ${header}\r\n${grid}`;
		const start = source.indexOf(token);
		const parse = () => parser.fromText(source);
		expect(parse).toThrow(ParseError);
		expect(parse).toThrow(
			expect.objectContaining({
				start,
				end: start + token.length,
				reason: expect.stringContaining(reason),
			})
		);
	}
);

it('reports an empty inventory at the header, not at the next grid row', () => {
	expect(() => StatueParkPuzzle.fromText('\n  Pieces:   \n...')).toThrow(
		/Line 2, column 10: Empty pieces inventory/
	);
});

it('retains original line numbers for grid errors after the inventory', () => {
	expect(() => DominosaPuzzle.fromText('\r\n Dominoes: 0-1\r\n0~')).toThrow(
		/Line 3, column 2:/
	);
});

it('reflects asymmetric statues and honors white circles', async () => {
	for (const [row, status] of [
		['.BB', 'sat'],
		['.WB', 'unsat'],
	]) {
		const puzzle = StatueParkPuzzle.fromText(`Pieces: L\n.WB\n..B\n${row}`);
		expect((await solve(puzzle)).status).toBe(status);
	}
});

it('counts fleet cells in both directions', async () => {
	for (const grid of [
		'101\n+---+\n1|...|\n+---+',
		'110\n+---+\n2|...|\n+---+',
	]) {
		const puzzle = BattleshipsPuzzle.fromText(`Fleet: 1 1\n${grid}`);
		expect((await solve(puzzle)).status).toBe('unsat');
	}
});

it(
	'solves the standard ten-ship fleet without permuting equal ships',
	{ timeout: 30000 },
	async () => {
		const puzzle = BattleshipsPuzzle.fromText(`
  1432113203
 +----------+
4|<.........|
2|.........O|
1|......M...|
2|..........|
2|.M........|
3|...<......|
1|.......^..|
2|..........|
1|..v.......|
2|.....O....|
 +----------+`);
		const session = new SolverSession(puzzle);
		const first = await session.nextSolution();
		expect.assert(first.status === 'sat');
		expect(first.output.trim()).toBe(`####......
......#..#
......#...
.#....#...
.#.......#
.#.##.....
.......#..
..#....#..
..#.......
.....#...#`);
		expect((await session.nextSolution()).status).toBe('unsat');
	}
);

it.each(['## ##', '## #/#', '## .##'])(
	'requires both equivalent pieces: %s',
	async (pieces) => {
		const input = `Pieces: ${pieces}\nBBW\nWWW\nWBB`;
		const session = new SolverSession(StatueParkPuzzle.fromText(input));
		expect((await session.nextSolution()).status).toBe('sat');
		expect((await session.nextSolution()).status).toBe('unsat');
		expect(
			(
				await solve(
					StatueParkPuzzle.fromText(input.replace('WBB', 'WWW'))
				)
			).status
		).toBe('unsat');
	}
);

it('enumerates every domino orientation and translation exactly once', async () => {
	const session = new SolverSession(
		StatueParkPuzzle.fromText('Pieces: ##\n...\n...')
	);
	const layouts = new Set<string>();
	for (let i = 0; i < 6; i++) {
		const result = await session.nextSolution();
		expect.assert(result.status === 'sat');
		layouts.add(result.output.trim());
	}
	// The central vertical domino would disconnect the remaining white cells.
	expect(layouts).toEqual(
		new Set([
			'##.\n...',
			'.##\n...',
			'...\n##.',
			'...\n.##',
			'#..\n#..',
			'..#\n..#',
		])
	);
	expect((await session.nextSolution()).status).toBe('unsat');
});
