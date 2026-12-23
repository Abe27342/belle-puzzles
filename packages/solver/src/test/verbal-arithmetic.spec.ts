import { afterAll, expect, it } from 'vitest';
import { ParseError } from '../lib/math-expression/parse-error.js';
import { parseExpression } from '../lib/math-expression/parser.js';
import { VerbalArithmeticPuzzle } from '../puzzles/verbal-arithmetic.js';
import {
	shutdownSolverRuntime,
	solve,
	SolverSession,
} from '../runtime/index.js';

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

it('solves a base-twelve carry puzzle with a two-character word and a digit above nine', async () => {
	const session = new SolverSession(
		VerbalArithmeticPuzzle.fromText(`AA + B = 100
base: 12`)
	);
	const result = await session.nextSolution();
	expect(result).toMatchObject({
		status: 'sat',
		output: `Assignments:
B = 1
A = [11]

Equations:
(([11][11] + 1) = 100)`,
	});
	expect(await session.nextSolution()).toEqual({ status: 'unsat' });
});

it('interprets ordinary input digits in the selected base, retaining decimal as the default', async () => {
	const equation = 'A + A = 10';
	for (const [suffix, assignedDigit] of [
		['', '5'],
		['\nbase: 10', '5'],
		['\r\nbase: 2\r\n \r\n', '1'],
	]) {
		const result = await solve(
			VerbalArithmeticPuzzle.fromText(equation + suffix)
		);
		expect(result).toMatchObject({
			status: 'sat',
			output: `Assignments:
A = ${assignedDigit}

Equations:
((${assignedDigit} + ${assignedDigit}) = 10)`,
		});
	}
});

it.each(['A = [11]', 'SEND + MORE = [11]58EF'])(
	'rejects bracket notation in input: %s',
	(line) => {
		expect(() =>
			VerbalArithmeticPuzzle.fromText(`${line}\nbase: 12`)
		).toThrow('found "["');
	}
);

it('reports invalid digits in the original equation even after a wider literal', () => {
	expect(() =>
		VerbalArithmeticPuzzle.fromText(`A = 0
10110 + 2 = B
base: 2`)
	).toThrow(`Line 2, column 9: Digit 2 is not valid in base 2.
2 | 10110 + 2 = B
  |         ^`);
});

it.each(['1', '0', '-3', '2.5', 'six', '', '9007199254740992'])(
	'rejects an invalid base: %j',
	(value) => {
		expect(() =>
			VerbalArithmeticPuzzle.fromText(`A = 1\nbase: ${value}`)
		).toThrow('Expected a decimal base');
	}
);

it.each(['base: 2\nA = 0', 'A = 1\nbase: 2\nbase: 3'])(
	'rejects a non-final or repeated declaration: %j',
	(source) => {
		expect(() => VerbalArithmeticPuzzle.fromText(source)).toThrow(
			'base declaration must be the last nonblank line'
		);
	}
);

it('limits the number of distinct letters to the chosen base', () => {
	expect(() => VerbalArithmeticPuzzle.fromText('AB = C\nbase: 2')).toThrow(
		'Maximum allowed is 2'
	);
});
