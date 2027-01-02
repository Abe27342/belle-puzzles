import { expect, it } from 'vitest';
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

it.each(['.11\n1X.\n1.X', '.11\n2XX'])(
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
		(await solve(BattleshipsPuzzle.fromText(`Fleet: 3\n.111\n3${row}`)))
			.status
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

it('rejects disconnected pieces', () => {
	expect(() => StatueParkPuzzle.fromText('Pieces: #.#\n...')).toThrow(
		/connected/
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
	for (const grid of ['.101\n1...', '.110\n2...']) {
		const puzzle = BattleshipsPuzzle.fromText(`Fleet: 1 1\n${grid}`);
		expect((await solve(puzzle)).status).toBe('unsat');
	}
});
