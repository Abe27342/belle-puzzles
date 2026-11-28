import { RippleEffectPuzzle } from '../puzzles/ripple-effect.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(RippleEffectPuzzle, [
	[
		'simple',
		`
AABBBBB
ABCAACC
CBAAACA
ABCBBAA
AACBBCC
ADCCEFG
ADEEEGG

.......
.......
....1..
...2...
..4....
.......
.......
`.trim(),
	],
]);
