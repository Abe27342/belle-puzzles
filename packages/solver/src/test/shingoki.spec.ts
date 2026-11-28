import { ShingokiPuzzle } from '../puzzles/shingoki.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(ShingokiPuzzle, [
	[
		'simple',
		`
BB
BB

22
22
`.trim(),
	],
	[
		// https://puzzling.stackexchange.com/questions/104786/shingoki-an-exploration-of-unicode
		'complex 2',
		`
..........B
...WBW.....
B....B.BB..
..W..B...W.
W..B......B
..BB.B....B
.W..B..W...
....BBB.W..
....W......
....B...BBW
B..........

..........5
...232.....
3....3.33..
..4..2...2.
7..2......2
..22.2....2
.4..2..5...
....223.2..
....5......
....3...222
9..........
`.trim(),
	],
]);
