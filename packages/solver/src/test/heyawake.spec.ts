import { HeyawakePuzzle } from '../index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(HeyawakePuzzle, [
	[
		// https://en.wikipedia.org/wiki/Heyawake
		'simple',
		`
AABBC
AACCD
BDCCD
BDCCD
BDCCD

1....
..4..
2....
.....
.....`,
	],
]);
