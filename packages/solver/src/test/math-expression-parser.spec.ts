import { describe, expect, it } from 'vitest';
import type {
	BinaryOperator,
	MathExpression,
} from '../lib/math-expression/ast.js';
import { parseExpression } from '../lib/math-expression/parser.js';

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
	it.each([
		['empty input', ''],
		['whitespace only', ' \t\n'],
		['missing operand', '1 + '],
		['missing right side of equality', '1 ='],
	])('rejects %s', (_name, text) => {
		expect(() => parseExpression(text)).toThrow('Unexpected end of input');
	});

	it.each([
		['empty parentheses', '()', ')'],
		['unknown operand', '1 + @', '@'],
		['consecutive operators', '1 + * 2', '*'],
		['unary minus outside the grammar', '-1', '-'],
	])('rejects %s', (_name, text, token) => {
		expect(() => parseExpression(text)).toThrow(
			`Unexpected token: ${token}`
		);
	});

	it.each([
		[
			'chained equality',
			'1=2=3',
			'Expected end of input, but got "="\nAt position 3 (row 0, col 3)',
		],
		[
			'equality inside parentheses',
			'(1=2)',
			'Expected token ")", but got "="\nAt position 2 (row 0, col 2)',
		],
		[
			'extra closing parenthesis',
			'1)',
			'Expected end of input, but got ")"\nAt position 1 (row 0, col 1)',
		],
		[
			'adjacent operands on separate lines',
			'12\n  34',
			'Expected end of input, but got "34"\nAt position 5 (row 1, col 2)',
		],
		[
			'unclosed group at end of input',
			'(12 + 3 ',
			'Expected token ")", but got "EOF"\nAt position 8 (row 0, col 8)',
		],
	])('reports the source location for %s', (_name, text, message) => {
		expect(() => parseExpression(text)).toThrow(new Error(message));
	});
});
