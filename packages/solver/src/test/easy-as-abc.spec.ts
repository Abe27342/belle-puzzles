import { expect, it } from 'vitest';
import { EasyAsABCPuzzle } from '../puzzles/easy-as-abc.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(EasyAsABCPuzzle);

testUniqueExamples(EasyAsABCPuzzle);

it('requires each letter once per line even with multiple blanks and no frame clues', async () => {
	const puzzle = EasyAsABCPuzzle.fromText(
		'Alphabet: X\n+---+\n|...|\n|...|\n|...|\n+---+'
	);
	const result = await solve(puzzle);
	expect.assert(result.status === 'sat');
	for (const line of puzzle.grid.faceLines()) {
		expect(line.map((face) => result.solution.get(face)).sort()).toEqual([
			0, 0, 1,
		]);
	}
});

it('rejects unknown clues and duplicate alphabet letters', () => {
	expect(() =>
		EasyAsABCPuzzle.fromText('D..\n+---+\n|...|\n|...|\n|...|\n+---+')
	).toThrow(/Invalid clue/);
	expect(() =>
		EasyAsABCPuzzle.fromText(`Alphabet: AAB\n${EasyAsABCPuzzle.example}`)
	).toThrow(/distinct/);
});

it('allows a custom alphabet and checks the first letter from the right', async () => {
	const input = 'Alphabet: XY\n+--+\n|X.|\n|..|\n+--+';
	expect((await solve(EasyAsABCPuzzle.fromText(input))).status).toBe('sat');
	expect(
		(await solve(EasyAsABCPuzzle.fromText(input.replace('|X.|', '|X.|X'))))
			.status
	).toBe('unsat');
});
