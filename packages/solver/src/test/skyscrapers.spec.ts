import { expect, it } from 'vitest';
import { SkyscrapersPuzzle } from '../puzzles/skyscrapers.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(SkyscrapersPuzzle);

testUniqueExamples(SkyscrapersPuzzle);

it('rejects a visibility count larger than the board', () => {
	expect(() => SkyscrapersPuzzle.fromText('2\n+-+\n|.|\n+-+')).toThrow(
		/Invalid clue/
	);
});

it('rejects a blocked view from the bottom', async () => {
	const puzzle = SkyscrapersPuzzle.fromText('+--+\n|1.|\n|..|\n+--+\n2.');
	expect((await solve(puzzle)).status).toBe('unsat');
});
