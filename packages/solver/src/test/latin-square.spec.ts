import { expect, it } from 'vitest';
import { LatinSquarePuzzle } from '../puzzles/latin-square.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(LatinSquarePuzzle);

testUniqueExamples(LatinSquarePuzzle);

it('rejects nonsquare grids and out-of-range givens', () => {
	expect(() => LatinSquarePuzzle.fromText('...')).toThrow(/square/);
	expect(() => LatinSquarePuzzle.fromText('0')).toThrow(/between/);
});
