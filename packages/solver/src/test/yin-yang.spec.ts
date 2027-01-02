import { YinYangPuzzle } from '../puzzles/yin-yang.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(YinYangPuzzle, [
	['monochrome block', 'BBW\nBBW'],
	['diagonal contact is not connectivity', 'BW\nWB'],
]);

testUniqueExamples(YinYangPuzzle);
