import { describe, expect, it } from 'vitest';
import { tokenize } from '../lib/math-expression/tokenizer.js';

describe('tokenize', () => {
	it.each(['', ' \t\r\n '])('produces no tokens for %j', (input) => {
		expect(tokenize(input)).toEqual([]);
	});

	it('preserves lexemes and their half-open offsets in the original input', () => {
		expect(tokenize('  _row2_A\t+\r\n 007')).toEqual([
			{ text: '_row2_A', start: 2, end: 9 },
			{ text: '+', start: 10, end: 11 },
			{ text: '007', start: 14, end: 17 },
		]);
	});

	it('separates adjacent words, operators, and parentheses without whitespace', () => {
		const input = '(SEND+MORE)=MONEY-2*3/4%5^6';
		expect(tokenize(input).map(({ text }) => text)).toEqual([
			'(',
			'SEND',
			'+',
			'MORE',
			')',
			'=',
			'MONEY',
			'-',
			'2',
			'*',
			'3',
			'/',
			'4',
			'%',
			'5',
			'^',
			'6',
		]);
	});

	it('keeps an unknown character for the parser to diagnose', () => {
		expect(tokenize('2@')).toEqual([
			{ text: '2', start: 0, end: 1 },
			{ text: '@', start: 1, end: 2 },
		]);
	});

	it('only joins an angle bracket and equals sign when adjacent', () => {
		expect(tokenize('<= >= < = >')).toEqual([
			{ text: '<=', start: 0, end: 2 },
			{ text: '>=', start: 3, end: 5 },
			{ text: '<', start: 6, end: 7 },
			{ text: '=', start: 8, end: 9 },
			{ text: '>', start: 10, end: 11 },
		]);
	});

	it('ends an identifier at the end of the source', () => {
		expect(tokenize('SEND')).toEqual([{ text: 'SEND', start: 0, end: 4 }]);
	});

	it('ends a number at the end of the source', () => {
		expect(tokenize('123')).toEqual([{ text: '123', start: 0, end: 3 }]);
	});
});
