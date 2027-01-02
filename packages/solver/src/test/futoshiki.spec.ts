import { expect, it } from 'vitest';
import { FutoshikiPuzzle } from '../puzzles/futoshiki.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(FutoshikiPuzzle);

testUniqueExamples(FutoshikiPuzzle);

it('rejects an inequality on the wrong axis', () => {
	expect(() =>
		FutoshikiPuzzle.fromText(FutoshikiPuzzle.example.replace('<', 'v'))
	).toThrow(/inequality/);
});
