import { SuguruPuzzle } from '../puzzles/suguru.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(SuguruPuzzle, [
	['diagonal conflict between rooms', 'AA\nBB\n\n12\n21'],
]);

testUniqueExamples(SuguruPuzzle);
