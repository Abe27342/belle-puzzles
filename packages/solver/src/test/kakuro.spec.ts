import { expect, it } from 'vitest';
import { KakuroPuzzle } from '../puzzles/kakuro.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(KakuroPuzzle);

it.each([
	['7.\n..', 'open runs'],
	['[3\\7].', 'open runs'],
	['[3\\x].\n..', 'Invalid number at 0,0'],
	['0.', 'positive Kakuro sum'],
])('rejects invalid clue %s', (text, message) => {
	expect(() => KakuroPuzzle.fromText(text)).toThrow(message);
});
