import { MinesweeperPuzzle } from '../puzzles/minesweeper.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(MinesweeperPuzzle, [
	['zero and diagonal mine', '01.\n011'],
	['clues cannot be mines', '11'],
]);

testUniqueExamples(MinesweeperPuzzle);
