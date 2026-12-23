import { afterAll, expect, it } from 'vitest';
import { ParseError } from '../lib/math-expression/parse-error.js';
import { parseExpression } from '../lib/math-expression/parser.js';
import { VerbalArithmeticPuzzle } from '../puzzles/verbal-arithmetic.js';
import { shutdownSolverRuntime, solve } from '../runtime/index.js';

afterAll(shutdownSolverRuntime);

it('parses equations in input order, ignoring only blank lines', () => {
	const puzzle = VerbalArithmeticPuzzle.fromText(`
	 SEND + MORE = MONEY

	2 * (A + 7) = B
`);
	expect(puzzle.expressions).toEqual([
		parseExpression('SEND + MORE = MONEY'),
		parseExpression('2 * (A + 7) = B'),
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

it('requires equations even when constructed directly from ASTs', () => {
	expect(
		() => new VerbalArithmeticPuzzle([parseExpression('A + B')])
	).toThrow('Expected an equation');
});

it.each(['A1', 'B_C'])('rejects the nonletter in %s', (word) => {
	expect(() => VerbalArithmeticPuzzle.fromText(`${word} = 23`)).toThrow(
		`Invalid character "${word[1]}" in variable name: ${word}`
	);
});

it.each([
	['A = 0', 'sat'],
	['AB = 1', 'unsat'],
	['A / (A - A) = 7', 'unsat'],
	['A % (A - A) = 7', 'unsat'],
	['A / 3 = 2', 'sat'],
	[
		`A = 7
A / 3 = 2`,
		'unsat',
	],
	[
		`A = 7
A % 3 = 1`,
		'sat',
	],
	['2 + 3 = 5', 'sat'],
	['2 + 3 = 6', 'unsat'],
])('%s is %s', async (text, status) => {
	const result = await solve(VerbalArithmeticPuzzle.fromText(text));
	expect(result.status).toBe(status);
});

it('reports each bad line against the original source, not the trimmed or filtered lines', () => {
	const source = '\r\n\tA B\r\n\rC = 2\nD +  \r\nE + F';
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
		{ start: source.indexOf('E + F'), end: source.length },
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
  |      ^

Line 6, column 1: Expected an equation
6 | E + F
  | ^^^^^`);
});
