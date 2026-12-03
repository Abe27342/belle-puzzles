import { describe, expect, it } from 'vitest';
import {
	puzzleAddedMessage,
	puzzleSolvedMessage,
	puzzleStatusMessage,
} from '../sync/logs.js';

describe('Discord log content limit', () => {
	it('bounds the formatted message, not just its individual fields', () => {
		const long = 'x'.repeat(2000);
		for (const content of [
			puzzleAddedMessage(long, long),
			puzzleSolvedMessage('Puzzle', long),
			puzzleStatusMessage('Puzzle', long),
			puzzleStatusMessage(long),
		]) {
			expect(content).toHaveLength(2000);
			expect(content.endsWith('...')).toBe(true);
		}
	});

	it('preserves a message at the limit and does not split a surrogate pair', () => {
		const prefix = 'x'.repeat(2000 - puzzleSolvedMessage('', '').length);
		expect(puzzleSolvedMessage(prefix, '')).toBe(
			`${prefix} solved! Answer: "".`
		);
		const name = 'x'.repeat(1996);
		expect(puzzleSolvedMessage(`${name}\u{1f9e9}`, '')).toBe(`${name}...`);
	});
});
