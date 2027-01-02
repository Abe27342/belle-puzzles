import { TapaPuzzle } from '../puzzles/tapa.js';
import { describeSuiteFromTestData, testUniqueExamples } from './utils.js';

describeSuiteFromTestData(TapaPuzzle, [
	['full ring', '...\n.8.\n...'],
	['corner run', '3.\n..'],
	['split edge runs', '...\n.[1,1].'],
	['no square', '3..3\n....'],
	['zero beside a white separator', '01.'],
]);

testUniqueExamples(TapaPuzzle, 'label');
