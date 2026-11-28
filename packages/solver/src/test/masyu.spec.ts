import { MasyuPuzzle } from '../puzzles/masyu.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(MasyuPuzzle, [
	[
		'black corners',
		`
B..
...
..B
`.trim(),
	],
]);
