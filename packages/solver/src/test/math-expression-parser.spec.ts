import { describe, expect, it } from 'vitest';
import type {
	BinaryOperator,
	MathExpression,
} from '../lib/math-expression/ast.js';
import { parseExpression } from '../lib/math-expression/parser.js';
import {
	formatParseError,
	ParseError,
} from '../lib/math-expression/parse-error.js';

const num = (value: number): MathExpression => ({ type: 'literal', value });
const variable = (name: string): MathExpression => ({ type: 'variable', name });
const bin = (
	op: BinaryOperator,
	lhs: MathExpression,
	rhs: MathExpression
): MathExpression => ({ type: 'binary', op, lhs, rhs });

describe('parseExpression', () => {
	it('parses a decimal literal with leading zeros', () => {
		expect(parseExpression('0042')).toEqual(num(42));
	});

	it('preserves the spelling of an identifier, including underscores and digits', () => {
		expect(parseExpression('_row2_A ')).toEqual(variable('_row2_A'));
	});

	it('parses a verbal arithmetic equation with one top-level equality', () => {
		expect(parseExpression('SEND + MORE = MONEY ')).toEqual(
			bin(
				'equals',
				bin('add', variable('SEND'), variable('MORE')),
				variable('MONEY')
			)
		);
	});

	it('binds powers before products, products before sums, and sums before equality', () => {
		expect(parseExpression('1+2*3^4=5-6/7')).toEqual(
			bin(
				'equals',
				bin(
					'add',
					num(1),
					bin('multiply', num(2), bin('pow', num(3), num(4)))
				),
				bin('subtract', num(5), bin('divide', num(6), num(7)))
			)
		);
	});

	it('groups addition and subtraction from the left', () => {
		expect(parseExpression('9-4-3+2')).toEqual(
			bin(
				'add',
				bin('subtract', bin('subtract', num(9), num(4)), num(3)),
				num(2)
			)
		);
	});

	it('groups division, modulo, and multiplication from the left at the same precedence', () => {
		expect(parseExpression('24/6%3*2')).toEqual(
			bin(
				'multiply',
				bin('mod', bin('divide', num(24), num(6)), num(3)),
				num(2)
			)
		);
	});

	it('groups powers from the right unless parentheses override them', () => {
		expect(parseExpression('2^3^4')).toEqual(
			bin('pow', num(2), bin('pow', num(3), num(4)))
		);
	});

	it('honors explicit grouping across whitespace and line breaks', () => {
		expect(parseExpression(' \t((2 ^ 3) ^ (4 +\r\n 5)) ')).toEqual(
			bin('pow', bin('pow', num(2), num(3)), bin('add', num(4), num(5)))
		);
	});

	it('parses an identifier with no trailing delimiter: parseExpression("SEND")', () => {
		expect(parseExpression('SEND')).toEqual(variable('SEND'));
	});
});

describe('parser diagnostics', () => {
	function parseInvalid(text: string): ParseError {
		try {
			parseExpression(text);
		} catch (error) {
			if (error instanceof ParseError) {
				return error;
			}
			throw error;
		}
		throw new Error('Expected parsing to fail');
	}

	const primary = 'a number, a variable, or "("';
	it.each([
		['empty input', ''],
		['whitespace only', ' \t\n'],
		['missing operand', '1 + '],
		['missing right side of equality', '1 ='],
	])('rejects %s', (_name, text) => {
		expect(parseInvalid(text)).toMatchObject({
			reason: `Expected ${primary}; found end of input.`,
			start: text.length,
			end: text.length,
		});
	});

	it.each([
		['empty parentheses', '()', ')'],
		['unknown operand', '1 + @', '@'],
		['consecutive operators', '1 + * 2', '*'],
		['unary minus outside the grammar', '-1', '-'],
	])('rejects %s', (_name, text, token) => {
		const start = text.indexOf(token);
		expect(parseInvalid(text)).toMatchObject({
			reason: `Expected ${primary}; found "${token}".`,
			start,
			end: start + token.length,
		});
	});

	it.each([
		[
			'chained equality',
			'1=2=3',
			'Line 1, column 4: Expected end of input; found "=".\n1 | 1=2=3\n  |    ^',
		],
		[
			'equality inside parentheses',
			'(1=2)',
			'Line 1, column 3: Expected ")"; found "=".\n1 | (1=2)\n  |   ^',
		],
		[
			'extra closing parenthesis',
			'1)',
			'Line 1, column 2: Expected end of input; found ")".\n1 | 1)\n  |  ^',
		],
		[
			'adjacent operands on separate lines',
			'12\n  34',
			'Line 2, column 3: Expected end of input; found "34".\n2 |   34\n  |   ^^',
		],
		[
			'unclosed group at end of input',
			'(12 + 3 ',
			'Line 1, column 9: Expected ")"; found end of input.\n1 | (12 + 3 \n  |         ^',
		],
		[
			'final empty line',
			'1 +\r\n',
			`Line 2, column 1: Expected ${primary}; found end of input.\n2 | \n  | ^`,
		],
	])('reports the source location for %s', (_name, text, message) => {
		expect(parseInvalid(text).message).toBe(message);
	});

	it('can display a fragment error against the full source without changing its span', () => {
		const before = '\r\n'.repeat(9) + 'Equation:\t';
		const fragment = 'SEND MORE';
		const source = before + fragment + '\r\nNEXT';
		const error = parseInvalid(fragment);
		expect(formatParseError(source, error, before.length)).toBe(
			'Line 10, column 16: Expected end of input; found "MORE".\n' +
				'10 | Equation:\tSEND MORE\n' +
				'   |          \t     ^^^^'
		);
		expect(error).toMatchObject({ start: 5, end: 9 });
	});

	it('places fragment EOF before the original newline, not at the end of the document', () => {
		const source = 'Puzzle\r\n1 +  \r\nNEXT';
		const fragment = '1 +  ';
		expect(
			formatParseError(
				source,
				parseInvalid(fragment),
				source.indexOf(fragment)
			)
		).toBe(
			`Line 2, column 6: Expected ${primary}; found end of input.\n2 | 1 +  \n  |      ^`
		);
	});
});
