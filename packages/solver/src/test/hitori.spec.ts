import { HitoriPuzzle } from '../puzzles/hitori.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(HitoriPuzzle, [
	[
		// https://en.wikipedia.org/wiki/Hitori
		'simple',
		`
48163257
36721654
23482861
41657735
72318512
35673184
64235478
87142356
`,
	],
]);
