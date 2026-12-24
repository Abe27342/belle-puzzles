import { describe, expect, it } from 'vitest';
import type {
	BinaryOperator,
	MathExpression,
} from '../lib/math-expression/ast.js';
import { parseExpression } from '../lib/math-expression/parser.js';
import { ParseError } from '../lib/math-expression/parse-error.js';

const num = (
	value: number,
	start: number,
	end = start + String(value).length
): MathExpression => ({ type: 'literal', value, span: { start, end } });
const variable = (name: string, start = 0): MathExpression => ({
	type: 'variable',
	name,
	span: { start, end: start + name.length },
});
const neg = (start: number, operand: MathExpression): MathExpression => ({
	type: 'unary',
	op: 'negate',
	operand,
	span: { start, end: operand.span.end },
});
const bin = (
	op: BinaryOperator,
	lhs: MathExpression,
	rhs: MathExpression
): MathExpression => ({
	type: 'binary',
	op,
	lhs,
	rhs,
	span: { start: lhs.span.start, end: rhs.span.end },
});

describe('parseExpression', () => {
	it('parses a decimal literal with leading zeros', () => {
		expect(parseExpression('0042')).toEqual(num(42, 0, 4));
	});

	it('preserves the spelling of an identifier, including underscores and digits', () => {
		expect(parseExpression('_row2_A ')).toEqual(variable('_row2_A'));
	});

	it('parses a verbal arithmetic equation with one top-level equality', () => {
		expect(parseExpression('SEND + MORE = MONEY ')).toEqual(
			bin(
				'equals',
				bin('add', variable('SEND'), variable('MORE', 7)),
				variable('MONEY', 14)
			)
		);
	});

	it('binds powers before products, products before sums, and sums before equality', () => {
		expect(parseExpression('1+2*3^4=5-6/7')).toEqual(
			bin(
				'equals',
				bin(
					'add',
					num(1, 0),
					bin('multiply', num(2, 2), bin('pow', num(3, 4), num(4, 6)))
				),
				bin(
					'subtract',
					num(5, 8),
					bin('divide', num(6, 10), num(7, 12))
				)
			)
		);
	});

	it.each([
		['<', 'lessThan'],
		['>', 'greaterThan'],
		['<=', 'lessThanOrEqual'],
		['>=', 'greaterThanOrEqual'],
	] as const)(
		'parses %s between complete arithmetic operands',
		(token, op) => {
			const right = 3 + token.length;
			expect(parseExpression(`A+1${token}2*B`)).toEqual(
				bin(
					op,
					bin('add', variable('A'), num(1, 2)),
					bin('multiply', num(2, right), variable('B', right + 2))
				)
			);
		}
	);

	it('groups addition and subtraction from the left', () => {
		expect(parseExpression('9-4-3+2')).toEqual(
			bin(
				'add',
				bin(
					'subtract',
					bin('subtract', num(9, 0), num(4, 2)),
					num(3, 4)
				),
				num(2, 6)
			)
		);
	});

	it('groups division, modulo, and multiplication from the left at the same precedence', () => {
		expect(parseExpression('24/6%3*2')).toEqual(
			bin(
				'multiply',
				bin('mod', bin('divide', num(24, 0), num(6, 3)), num(3, 5)),
				num(2, 7)
			)
		);
	});

	it('groups powers from the right unless parentheses override them', () => {
		expect(parseExpression('2^3^4')).toEqual(
			bin('pow', num(2, 0), bin('pow', num(3, 2), num(4, 4)))
		);
	});

	it('binds unary minus outside powers but inside products', () => {
		expect(parseExpression('-2^2*3')).toEqual(
			bin('multiply', neg(0, bin('pow', num(2, 1), num(2, 3))), num(3, 5))
		);
		expect(parseExpression('(-2)^2')).toEqual(
			bin('pow', neg(1, num(2, 2)), num(2, 5))
		);
		expect(parseExpression('x^-y^z')).toEqual(
			bin(
				'pow',
				variable('x'),
				neg(2, bin('pow', variable('y', 3), variable('z', 5)))
			)
		);
	});

	it('disambiguates adjacent minus signs and keeps the original leaf span', () => {
		expect(parseExpression('x-- -(0011)')).toEqual(
			bin('subtract', variable('x'), neg(2, neg(4, num(11, 6, 10))))
		);
	});

	it('honors explicit grouping across whitespace and line breaks', () => {
		expect(parseExpression(' \t((2 ^ 3) ^ (4 +\r\n 5)) ')).toEqual(
			bin(
				'pow',
				bin('pow', num(2, 4), num(3, 8)),
				bin('add', num(4, 14), num(5, 20))
			)
		);
	});

	it('keeps exact leaf spans inside redundant parentheses', () => {
		expect(parseExpression(' ((A)) + (A) ')).toEqual(
			bin('add', variable('A', 3), variable('A', 10))
		);
		expect(parseExpression('((007))')).toEqual(num(7, 2, 5));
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

	const operand = 'a number, a variable, "-", or "("';
	it.each([
		['empty input', ''],
		['whitespace only', ' \t\n'],
		['missing operand', '1 + '],
		['missing operand after unary minus', '1 * - '],
		['missing right side of equality', '1 ='],
		['missing right side of inequality', '1 >= '],
		[
			'missing operand in a power on the right side of equality',
			'A = B*C^',
		],
	])('rejects %s', (_name, text) => {
		expect(parseInvalid(text)).toMatchObject({
			reason: `Expected ${operand}; found end of input.`,
			start: text.length,
			end: text.length,
		});
	});

	it.each([
		['A<B<C', 3, '<'],
		['A<=B>=C', 4, '>='],
		['A=B<C', 3, '<'],
		['A>B=C', 3, '='],
	] as const)('rejects a second comparison in %s', (input, start, token) => {
		expect(parseInvalid(input)).toMatchObject({
			reason: `Expected end of input; found "${token}".`,
			start,
			end: start + token.length,
		});
	});

	it.each([
		['empty parentheses', '()', ')'],
		['unknown operand', '1 + @', '@'],
		['consecutive operators', '1 + * 2', '*'],
		['missing operand before comparison', 'x < - = 2', '='],
		['unsupported unary plus', '+1', '+'],
		['space inside a comparison token', '1 < = 2', '='],
	])('rejects %s', (_name, text, token) => {
		const start = text.indexOf(token);
		expect(parseInvalid(text)).toMatchObject({
			reason: `Expected ${operand}; found "${token}".`,
			start,
			end: start + token.length,
		});
	});

	it.each([
		[
			'chained equality',
			'1=2=3',
			`Line 1, column 4: Expected end of input; found "=".
1 | 1=2=3
  |    ^`,
		],
		[
			'equality inside parentheses',
			'(1=2)',
			`Line 1, column 3: Expected ")"; found "=".
1 | (1=2)
  |   ^`,
		],
		[
			'inequality inside parentheses',
			'A+(B<=C)',
			`Line 1, column 5: Expected ")"; found "<=".
1 | A+(B<=C)
  |     ^^`,
		],
		[
			'extra closing parenthesis',
			'1)',
			`Line 1, column 2: Expected end of input; found ")".
1 | 1)
  |  ^`,
		],
		[
			'adjacent operands on separate lines',
			`12
  34`,
			`Line 2, column 3: Expected end of input; found "34".
2 |   34
  |   ^^`,
		],
		[
			'unclosed group at end of input',
			'(12 + 3 ',
			`Line 1, column 9: Expected ")"; found end of input.
1 | (12 + 3${' '}
  |         ^`,
		],
		[
			'final empty line',
			'1 +\r\n',
			`Line 2, column 1: Expected ${operand}; found end of input.
2 |${' '}
  | ^`,
		],
	])('reports the source location for %s', (_name, text, message) => {
		expect(parseInvalid(text).message).toBe(message);
	});

	it('aligns the underline after a tab on a two-digit line number', () => {
		const source = '\r\n'.repeat(9) + 'SEND\tMORE';
		const error = parseInvalid(source);
		expect(error.message).toBe(
			`Line 10, column 6: Expected end of input; found "MORE".
10 | SEND\tMORE
   |     \t^^^^`
		);
		expect(error).toMatchObject({ start: 23, end: 27 });
	});
});
