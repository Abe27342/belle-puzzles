import { expect, it } from 'vitest';
import { MainarizumuPuzzle } from '../puzzles/mainarizumu.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(MainarizumuPuzzle);

it.each([
	['.-.-.\n|#^#|\n.-.-.\n|#|#|\n.-.-.', 'point toward an adjacent cell'],
	['.-.-.\n|#|#|\n.>.-.\n|#|#|\n.-.-.', 'point toward an adjacent cell'],
	['.1.-.\n|#|#|\n.-.-.\n|#|#|\n.-.-.', 'internal edge'],
	['.-.-.\n|2|#|\n.-.-.\n|#|#|\n.-.-.', 'internal edge'],
	['.-.-.\n|#0#|\n.-.-.\n|#|#|\n.-.-.', 'between 1 and 1'],
	['.-.-.\n|#|#|\n.-.-.', 'square grid'],
])('rejects misplaced or invalid clues in %s', (input, message) => {
	expect(() => MainarizumuPuzzle.fromText(input)).toThrow(message);
});
