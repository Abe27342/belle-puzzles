import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLexer, EOF } from '../lib/math-expression/lexer.js';
import { tokenize } from '../lib/math-expression/tokenizer.js';

vi.mock('../lib/math-expression/tokenizer.js');

describe('lexer cursor', () => {
	const source = ` 123
  + 4`;
	beforeEach(() => {
		vi.mocked(tokenize).mockReturnValue([
			{ text: '123', start: 1, end: 4 },
			{ text: '+', start: 7, end: 8 },
			{ text: '4', start: 9, end: 10 },
		]);
	});

	it('peeks without advancing and consumes one whole token at a time', () => {
		const lexer = createLexer(source);
		expect(lexer.peekSpan()).toEqual({ start: 1, end: 4 });
		expect(lexer.peek()).toBe('123');
		expect(lexer.peek()).toBe('123');
		expect(lexer.consume()).toBe('123');
		expect(lexer.peekSpan()).toEqual({ start: 7, end: 8 });
		expect(lexer.consume()).toBe('+');
		expect(lexer.consume()).toBe('4');
		expect(lexer.peek()).toBe(EOF);
		expect(lexer.peekSpan()).toEqual({
			start: source.length,
			end: source.length,
		});
	});

	it('does not advance on a mismatch and consumes a successful match', () => {
		const lexer = createLexer(source);
		expect(lexer.match('+')).toBe(false);
		expect(lexer.match('123')).toBe(true);
		expect(lexer.expect('+')).toBe('+');
		expect(lexer.peek()).toBe('4');
	});

	it('leaves the cursor at the unexpected token after a failed expectation', () => {
		const lexer = createLexer(source);
		expect(() => lexer.expect('-')).toThrow('Expected "-"; found "123".');
		expect(lexer.consume()).toBe('123');
	});

	it('reports a mismatched token at its source span', () => {
		const lexer = createLexer(source);
		lexer.consume();
		expect(() => lexer.expect('=')).toThrow(
			expect.objectContaining({
				name: 'ParseError',
				start: 7,
				end: 8,
				message: `Line 2, column 3: Expected "="; found "+".
2 |   + 4
  |   ^`,
			})
		);
	});

	it('rejects consuming a token from empty input', () => {
		vi.mocked(tokenize).mockReturnValue([]);
		const lexer = createLexer('');
		expect(lexer.peek()).toBe(EOF);
		expect(() => lexer.consume()).toThrow(
			expect.objectContaining({
				start: 0,
				end: 0,
				message: `Line 1, column 1: Expected a token; found end of input.
1 |${' '}
  | ^`,
			})
		);
	});

	it('can expect EOF after the last token', () => {
		const lexer = createLexer(source);
		lexer.consume();
		lexer.consume();
		lexer.consume();
		lexer.expectEnd();
		expect(lexer.peek()).toBe(EOF);
	});

	it('does not match any literal at EOF', () => {
		vi.mocked(tokenize).mockReturnValue([]);
		const lexer = createLexer('');
		expect(lexer.peek()).toBe(EOF);
		expect(lexer.match('')).toBe(false);
		expect(lexer.match('(')).toBe(false);
		expect(lexer.peek()).toBe(EOF);
	});

	it('locates an expected token at EOF after trailing whitespace', () => {
		vi.mocked(tokenize).mockReturnValue([]);
		const lexer = createLexer(' \n  ');
		expect(() => lexer.expect(')')).toThrow(
			expect.objectContaining({
				start: 4,
				end: 4,
				message: `Line 2, column 3: Expected ")"; found end of input.
2 | ${'  '}
  |   ^`,
			})
		);
	});
});
