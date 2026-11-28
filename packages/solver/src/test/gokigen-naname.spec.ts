import { GokigenNanamePuzzle } from '../puzzles/gokigen-naname.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(GokigenNanamePuzzle, [
	[
		// https://en.wikipedia.org/wiki/Gokigen_Naname
		'complex 1',
		`
.0...02....
..21.3.31.1
0.1421..23.
..2..222.2.
....3..3221
.3.....2.3.
1.2..23..2.
..4.11.1.11
.3..4......
0223..22320
....1..1...
		`,
	],
]);
