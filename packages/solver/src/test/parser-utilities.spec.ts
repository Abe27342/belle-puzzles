import { describe, expect, expectTypeOf, it } from 'vitest';
import { createLexer } from '../lib/math-expression/lexer.js';
import { ParseError } from '../lib/math-expression/parse-error.js';
import {
	chainLeft,
	chainRight,
	constant,
	many,
	map,
	match,
	oneOf,
	optional,
	sequence,
	type BinaryOp,
	type Parser,
} from '../lib/math-expression/parser-utilities.js';

describe('parser utilities', () => {
	const operator = oneOf(constant('*'), constant('/'), constant('%'));

	it('parses heterogeneous sequences and preserves literal types', () => {
		const rule = sequence(operator, map(constant('42'), Number));
		expectTypeOf(rule).toEqualTypeOf<Parser<['*' | '/' | '%', number]>>();
		const lexer = createLexer('% 42 +');
		expect(rule(lexer)).toEqual(match(['%', 42]));
		expect(lexer.peek()).toBe('+');
	});

	it('tries arbitrary alternatives in order and stops at the first match', () => {
		const rule = oneOf(
			map(constant('A'), () => 1),
			sequence(constant('A'), constant('B'))
		);
		expectTypeOf(rule).toEqualTypeOf<Parser<number | ['A', 'B']>>();
		const lexer = createLexer('A B');
		expect(rule(lexer)).toEqual(match(1));
		expect(lexer.peek()).toBe('B');
	});

	it('reports all alternatives at the unexpected token without consuming it', () => {
		const lexer = createLexer('  +');
		expect(operator(lexer)).toEqual({
			ok: false,
			start: 2,
			expected: '"*" or "/" or "%"',
		});
		expect(lexer.peek()).toBe('+');
	});

	it('returns function values unchanged, including the optional fallback', () => {
		const identity = (n: number) => n;
		const twice = (n: number) => n * 2;
		const rule = optional(
			map(constant('*'), () => twice),
			identity
		);
		const lexer = createLexer('* /');
		expect(rule(lexer)).toEqual(match(twice));
		expect(rule(lexer)).toEqual(match(identity));
		expect(lexer.peek()).toBe('/');
	});

	it('stops repetition on a mismatch or EOF, including after zero matches', () => {
		const rule = many(operator);
		const lexer = createLexer('/ % * +');
		expect(rule(lexer)).toEqual(match(['/', '%', '*']));
		expect(rule(lexer)).toEqual(match([]));
		expect(lexer.consume()).toBe('+');
		expect(rule(lexer)).toEqual(match([]));
	});

	it('does not retry a choice or finish an optional or repetition after a partial match', () => {
		const pair = sequence(constant('='), constant('A'));
		for (const rule of [
			oneOf(pair, constant('=')),
			optional(pair, ['=', 'A']),
			many(pair),
		]) {
			expect(rule(createLexer('='))).toEqual({
				ok: false,
				start: 1,
				expected: '"A"',
			});
		}
	});

	it('does not treat non-mismatch errors as an absent alternative', () => {
		const error = new ParseError('', 'Invalid value', 0, 0);
		const invalid: Parser<string> = () => {
			throw error;
		};
		for (const rule of [
			oneOf(invalid, constant('A')),
			optional(invalid, ''),
			many(invalid),
		]) {
			expect(() => rule(createLexer('A'))).toThrow(error);
		}
	});

	it('rejects a repeated parser that succeeds without advancing', () => {
		const rule = many(optional(constant('+'), '+'));
		expect(() => rule(createLexer('+'))).toThrow(
			'consumes a token on success'
		);
	});
});

describe('infix chains', () => {
	const operand = oneOf(constant('A'), constant('B'), constant('C'));
	const operator = map(
		oneOf(constant('+'), constant('-')),
		(op): BinaryOp<string> =>
			(a, b) =>
				`(${a}${op}${b})`
	);
	const left = chainLeft<string>(operand, operator);
	const right = chainRight<string>(operand, operator);

	it('uses each operator with the correct operands in both fold directions', () => {
		expect(left(createLexer('A - B + C'))).toEqual(match('((A-B)+C)'));
		expect(right(createLexer('A - B + C'))).toEqual(match('(A-(B+C))'));
	});

	it('returns a lone operand and rejects a trailing operator', () => {
		for (const rule of [left, right]) {
			expect(rule(createLexer('A'))).toEqual(match('A'));
			expect(rule(createLexer('A -'))).toEqual({
				ok: false,
				start: 3,
				expected: '"A" or "B" or "C"',
			});
		}
	});
});
