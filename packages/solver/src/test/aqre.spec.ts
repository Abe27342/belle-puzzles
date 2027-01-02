import { AqrePuzzle } from '../puzzles/aqre.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(AqrePuzzle, [
	['four black across borders', 'ABCD\n\n1111'],
	['four white vertically', 'A\nB\nC\nD\nE\n\n0\n0\n0\n0\n1'],
	['diagonal only', 'AB\nCD\n\n10\n01'],
]);

testUniqueExamples(AqrePuzzle, 'corner-number');
