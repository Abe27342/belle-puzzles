import { CreekPuzzle } from '../puzzles/creek.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(CreekPuzzle, [
	['impossible corner', '2.\n..'],
	['disconnected whites', '01.0\n....'],
	['zero', '0.\n..'],
]);

testUniqueExamples(CreekPuzzle, 'vertex-number');
