import { expect, it } from 'vitest';
import { createConstraintExtensions } from '../lib/constraint-utils.js';
import { z3 } from '../runtime/index.js';

it('treats impossible cardinalities as false, including on empty lists', async () => {
	const context = new z3.Context<string>('exactly');
	const solver = new context.Solver();
	const { Exactly, on, off } = createConstraintExtensions(context, solver);
	expect(await solver.check(Exactly([], 0))).toBe('sat');
	expect(await solver.check(Exactly([], 1))).toBe('unsat');
	expect(await solver.check(Exactly([on], -1))).toBe('unsat');
	expect(await solver.check(Exactly([on], 2))).toBe('unsat');
	expect(await solver.check(Exactly([on, off], 1))).toBe('sat');
	expect(await solver.check(Exactly([on, off], 0))).toBe('unsat');
});
