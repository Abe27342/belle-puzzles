import { afterAll, expect, it } from 'vitest';
import { SystemOfEquationsPuzzle } from '../puzzles/system-of-equations.js';
import {
	shutdownSolverRuntime,
	solve,
	SolverSession,
} from '../runtime/index.js';

afterAll(shutdownSolverRuntime);

it('solves the registered example using whole names, not digits', async () => {
	const session = new SolverSession(
		SystemOfEquationsPuzzle.fromText(SystemOfEquationsPuzzle.example)
	);
	expect(await session.nextSolution()).toMatchObject({
		status: 'sat',
		output: `Assignments:
apples = 20
pears = 10

Equations:
((20 + 10) = 30)
(20 = (2 * 10))`,
	});
	expect(await session.nextSolution()).toEqual({ status: 'unsat' });
});

it('keeps names case-sensitive and permits equal, negative, and arbitrarily large integer assignments', async () => {
	const puzzle = SystemOfEquationsPuzzle.fromText(`x_1 + 7 = 0
X_1 = x_1
big = 9007199254740991 * 2 + 1`);
	expect(await solve(puzzle)).toMatchObject({
		status: 'sat',
		output: `Assignments:
x_1 = -7
X_1 = -7
big = 18014398509481983

Equations:
((-7 + 7) = 0)
(-7 = -7)
(18014398509481983 = ((9007199254740991 * 2) + 1))`,
	});
});

it('enumerates distinct assignments and respects explicit bounds', async () => {
	const session = new SolverSession(
		SystemOfEquationsPuzzle.fromText(`x >= 0
x < 2
y = x`)
	);
	const outputs = new Set<string>();
	for (let i = 0; i < 2; i++) {
		const result = await session.nextSolution();
		expect(result.status).toBe('sat');
		if (result.status === 'sat') {
			outputs.add(result.output.split('\n\n')[0]);
		}
	}
	expect(outputs).toEqual(
		new Set(['Assignments:\nx = 0\ny = 0', 'Assignments:\nx = 1\ny = 1'])
	);
	expect(await session.nextSolution()).toEqual({ status: 'unsat' });
});

it('accepts negative bounds and preserves signs when rendering substituted values', async () => {
	const puzzle = SystemOfEquationsPuzzle.fromText(`x >= -3
x < -2
-x = 3
x^2 = 9`);
	expect(await solve(puzzle)).toMatchObject({
		status: 'sat',
		output: `Assignments:
x = -3

Equations:
(-3 >= (-3))
(-3 < (-2))
((-(-3)) = 3)
(((-3) ^ 2) = 9)`,
	});
});

it.each(['x > 0\nx <= 0', 'x = 7 / 2', 'x = 0 / 0', 'x = 1 % 0'])(
	'rejects inconsistent or undefined arithmetic: %s',
	async (text) => {
		expect(await solve(SystemOfEquationsPuzzle.fromText(text))).toEqual({
			status: 'unsat',
		});
	}
);

it('counts a true constant-only system as one empty assignment', async () => {
	const session = new SolverSession(
		SystemOfEquationsPuzzle.fromText('12 / 2 = 6')
	);
	expect(await session.nextSolution()).toMatchObject({
		status: 'sat',
		output: 'Assignments:\n(none)\n\nEquations:\n((12 / 2) = 6)',
	});
	expect(await session.nextSolution()).toEqual({ status: 'unsat' });
});

it('rejects empty input and verbal-arithmetic base declarations', () => {
	expect(() => SystemOfEquationsPuzzle.fromText(' \r\n')).toThrow(
		'Enter at least one equation.'
	);
	expect(() => SystemOfEquationsPuzzle.fromText('x = 1\nbase: 2')).toThrow(
		'Line 2, column 5'
	);
});

it('reports oversized literals and missing comparisons at the original positions', () => {
	expect(() =>
		SystemOfEquationsPuzzle.fromText(
			'x = 1\r\n\r\n x = 9007199254740993\r\n x + 1'
		)
	).toThrow(
		`Line 3, column 6: Integer literal exceeds the safe integer range.
3 |  x = 9007199254740993
  |      ^^^^^^^^^^^^^^^^

Line 4, column 2: Expected an equation (=, <, >, <=, or >=)
4 |  x + 1
  |  ^^^^^`
	);
});
