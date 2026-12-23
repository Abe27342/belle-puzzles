import { expect, it } from 'vitest';
import { ParseError } from '../lib/math-expression/parse-error.js';
import { parseExpression } from '../lib/math-expression/parser.js';
import { VerbalArithmeticPuzzle } from '../puzzles/verbal-arithmetic.js';

it('parses expressions and equations in input order, ignoring only blank lines', () => {
	const puzzle = VerbalArithmeticPuzzle.fromText(`
	 SEND + MORE = MONEY

	2 * (A + 7)
`);
	expect(puzzle.expressions).toEqual([
		parseExpression('SEND + MORE = MONEY'),
		parseExpression('2 * (A + 7)'),
	]);
});

it('requires at least one expression at puzzle construction', () => {
	expect(() => new VerbalArithmeticPuzzle([])).toThrow(
		'Enter at least one expression.'
	);
	expect(() => VerbalArithmeticPuzzle.fromText(' \r\n\t\r')).toThrow(
		'Enter at least one expression.'
	);
});

it('reports each bad line against the original source, not the trimmed or filtered lines', () => {
	const source = '\r\n\tA B\r\n\rC = 2\nD +  \r\nE = F';
	let failure: unknown;
	try {
		VerbalArithmeticPuzzle.fromText(source);
	} catch (error) {
		failure = error;
	}
	expect(failure).toBeInstanceOf(AggregateError);
	if (!(failure instanceof AggregateError)) {
		throw new Error('Expected an aggregate syntax error');
	}
	const badToken = source.indexOf('B');
	const missingOperand = source.indexOf('\r\nE');
	expect(failure.errors).toMatchObject([
		{ start: badToken, end: badToken + 1 },
		{ start: missingOperand, end: missingOperand },
	]);
	expect(failure.errors.every((error) => error instanceof ParseError)).toBe(
		true
	);
	expect(failure.message)
		.toBe(`Line 2, column 4: Expected end of input; found "B".
2 | \tA B
  | \t  ^

Line 5, column 6: Expected a number, a variable, or "("; found end of input.
5 | D +${'  '}
  |      ^`);
});
