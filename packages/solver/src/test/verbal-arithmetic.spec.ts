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
		parseExpression('\t SEND + MORE = MONEY'),
		parseExpression('\t2 * (A + 7) = B'),
	]);
});

it('requires at least one equation at puzzle construction', () => {
	expect(() => new VerbalArithmeticPuzzle([])).toThrow(
		'Enter at least one equation.'
	);
	expect(() => VerbalArithmeticPuzzle.fromText(' \r\n\t\r')).toThrow(
		'Enter at least one equation.'
	);
});

it('requires a comparison even when constructed directly from ASTs', () => {
	expect(
		() => new VerbalArithmeticPuzzle([parseExpression('A + B')])
	).toThrow('Expected an equation');
});

it.each(['A1', 'B_C'])('rejects the nonletter in %s', (word) => {
	expect(() => VerbalArithmeticPuzzle.fromText(`${word} = 23`)).toThrow(
		`Invalid character "${word[1]}" in variable name: ${word}`
	);
	expect(
		() => new VerbalArithmeticPuzzle([parseExpression(`${word} = 23`)])
	).toThrow(`Invalid character "${word[1]}" in variable name: ${word}`);
});

it('rebases invalid-name spans and reports them alongside other bad lines', () => {
	expect(() =>
		VerbalArithmeticPuzzle.fromText(
			'AB = 2\r\n\r\n  SEND + (M0RE) = MONEY\r\nA +\r\nB_C = A'
		)
	).toThrow(`Line 3, column 12: Invalid character "0" in variable name: M0RE
3 |   SEND + (M0RE) = MONEY
  |            ^

Line 4, column 4: Expected a number, a variable, "-", or "("; found end of input.
4 | A +
  |    ^

Line 5, column 2: Invalid character "_" in variable name: B_C
5 | B_C = A
  |  ^`);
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
	['3 < 3', 'unsat'],
	['3 > 3', 'unsat'],
	['3 <= 2', 'unsat'],
	['2 >= 3', 'unsat'],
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

Line 5, column 6: Expected a number, a variable, "-", or "("; found end of input.
5 | D +${'  '}
  |      ^

Line 6, column 1: Expected an equation (=, <, >, <=, or >=)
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

it('solves and renders equalities and inequalities together in the selected base', async () => {
	const session = new SolverSession(
		VerbalArithmeticPuzzle.fromText(`A > 9
A < 10
2 * B >= 2
B <= 1
A + B = 10
base: 12`)
	);
	expect(await session.nextSolution()).toMatchObject({
		status: 'sat',
		output: `Assignments:
B = 1
A = [11]

Equations:
([11] > 9)
([11] < 10)
((2 * 1) >= 2)
(1 <= 1)
(([11] + 1) = 10)`,
	});
	expect(await session.nextSolution()).toEqual({ status: 'unsat' });
});

it('negates the value of a whole word or base-specific literal, not its digits', async () => {
	const puzzle = VerbalArithmeticPuzzle.fromText('-AB = -0010\nbase: 2');
	expect(await solve(puzzle)).toMatchObject({
		status: 'sat',
		output: 'Assignments:\nB = 0\nA = 1\n\nEquations:\n((-10) = (-10))',
	});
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

it('preserves original spans even when a literal has a different width in decimal', () => {
	const line = ' (0001011) + 01 = A';
	const [eq] = VerbalArithmeticPuzzle.fromText(
		`${line}\nbase: 2`
	).expressions;
	expect(eq).toMatchObject({
		span: { start: 2, end: line.length },
		lhs: {
			lhs: { type: 'literal', value: 11, span: { start: 2, end: 9 } },
			rhs: { type: 'literal', value: 1, span: { start: 13, end: 15 } },
		},
		rhs: { type: 'variable', name: 'A', span: { start: 18, end: 19 } },
	});
});

it('decodes binary digits from source even when the decimal spelling would round', () => {
	const bits = '1'.repeat(53);
	const [eq] = VerbalArithmeticPuzzle.fromText(
		`A = ${bits}\nbase: 2`
	).expressions;
	expect(eq).toMatchObject({ rhs: { value: Number.MAX_SAFE_INTEGER } });
	expect(() =>
		VerbalArithmeticPuzzle.fromText(`A = ${bits}0\nbase: 2`)
	).toThrow(
		`Line 1, column 5: Integer literal exceeds the safe integer range.
1 | A = ${bits}0
  |     ${'^'.repeat(54)}`
	);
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
