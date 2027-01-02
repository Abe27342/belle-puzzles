import { expect, it } from 'vitest';
import { EasyAsABCPuzzle } from '../puzzles/easy-as-abc.js';
import { FutoshikiPuzzle } from '../puzzles/futoshiki.js';
import { LatinSquarePuzzle } from '../puzzles/latin-square.js';
import { SkyscrapersPuzzle } from '../puzzles/skyscrapers.js';
import { SolverSession, solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

for (const parser of [
	LatinSquarePuzzle,
	FutoshikiPuzzle,
	SkyscrapersPuzzle,
	EasyAsABCPuzzle,
]) {
	describeSuiteFromTestData(parser);
	it(`${parser.name} has a unique example`, { timeout: 60000 }, async () => {
		const session = new SolverSession(parser.fromText(parser.example));
		expect((await session.nextSolution()).status).toBe('sat');
		expect((await session.nextSolution()).status).toBe('unsat');
	});
}

it('rejects invalid sizes, numbers, inequalities and frame clues', () => {
	expect(() => LatinSquarePuzzle.fromText('...')).toThrow(/square/);
	expect(() => LatinSquarePuzzle.fromText('0')).toThrow(/between/);
	expect(() =>
		FutoshikiPuzzle.fromText(FutoshikiPuzzle.example.replace('<', 'v'))
	).toThrow(/inequality/);
	expect(() => SkyscrapersPuzzle.fromText('2\n+-+\n|.|\n+-+')).toThrow(
		/Invalid clue/
	);
	expect(() =>
		EasyAsABCPuzzle.fromText('D..\n+---+\n|...|\n|...|\n|...|\n+---+')
	).toThrow(/Invalid clue/);
	expect(() =>
		EasyAsABCPuzzle.fromText(`Alphabet: AAB\n${EasyAsABCPuzzle.example}`)
	).toThrow(/distinct/);
});

it('rejects a blocked view from the bottom', async () => {
	const puzzle = SkyscrapersPuzzle.fromText('+--+\n|1.|\n|..|\n+--+\n2.');
	expect((await solve(puzzle)).status).toBe('unsat');
});

it('allows a custom alphabet and checks the first letter from the right', async () => {
	const input = 'Alphabet: XY\n+--+\n|X.|\n|..|\n+--+';
	expect((await solve(EasyAsABCPuzzle.fromText(input))).status).toBe('sat');
	expect(
		(await solve(EasyAsABCPuzzle.fromText(input.replace('|X.|', '|X.|X'))))
			.status
	).toBe('unsat');
});
