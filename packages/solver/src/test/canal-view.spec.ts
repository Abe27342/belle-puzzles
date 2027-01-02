import { CanalViewPuzzle } from '../puzzles/canal-view.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(CanalViewPuzzle, [
	['blocked view', '1.1.'],
	['no square', '2..\n2..'],
	['disconnected shading', '.2.'],
]);

testUniqueExamples(CanalViewPuzzle, 'number');
