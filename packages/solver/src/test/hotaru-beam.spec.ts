import { HotaruBeamPuzzle } from '../puzzles/hotaru-beam.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(HotaruBeamPuzzle, [
	[
		'returning to the starting firefly does not count as a fourth turn',
		`
E.
..

3.
..
`.trim(),
	],
]);
