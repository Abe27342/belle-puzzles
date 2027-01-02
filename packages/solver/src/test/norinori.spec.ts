import { NorinoriPuzzle } from '../puzzles/norinori.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(NorinoriPuzzle, [['touching dominoes', 'AABB']]);

testUniqueExamples(NorinoriPuzzle);
