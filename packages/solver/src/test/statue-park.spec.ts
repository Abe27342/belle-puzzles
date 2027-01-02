import { expect, it } from 'vitest';
import { StatueParkPuzzle } from '../puzzles/statue-park.js';
import { SolverSession, solve } from '../runtime/index.js';
import {
	describeSuiteFromTestData,
	testUniqueExamples,
	testInventoryErrors,
} from './utils.js';

describeSuiteFromTestData(StatueParkPuzzle);

testUniqueExamples(StatueParkPuzzle);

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

testInventoryErrors(StatueParkPuzzle, [
	['Pieces: L #.#', '...', '#.#', 'connected'],
	['Pieces: O ##/#', '...', '##/#', 'Invalid piece'],
]);

it('reports an empty inventory at the header, not at the next grid row', () => {
	expect(() => StatueParkPuzzle.fromText('\n  Pieces:   \n...')).toThrow(
		/Line 2, column 10: Empty pieces inventory/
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
