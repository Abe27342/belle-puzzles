import { expect, it } from 'vitest';
import { EasyAsABCPuzzle } from '../puzzles/easy-as-abc.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(EasyAsABCPuzzle);

testUniqueExamples(EasyAsABCPuzzle);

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
