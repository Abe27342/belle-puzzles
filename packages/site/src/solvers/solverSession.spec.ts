import { describe, expect, it } from 'vitest';
import { initialSession, solverReducer } from './solverSession';
import type { SolverSolution } from './protocol';

describe('solver session', () => {
	const first: SolverSolution = { type: 'solution', output: 'one' };
	const second: SolverSolution = { type: 'solution', output: 'two' };
	const searching = solverReducer(initialSession, { type: 'start' });
	const checking = solverReducer(searching, first);
	const ready = solverReducer(checking, second);

	it('reveals the probe on demand before requesting more work', () => {
		expect(ready.solutions).toEqual([first]);
		const revealed = solverReducer(ready, { type: 'next' });
		expect(revealed.solutions).toEqual([first, second]);
		expect(solverReducer(revealed, { type: 'next' }).phase).toBe('next');
	});

	it('distinguishes unsatisfiable, unique and exhausted searches', () => {
		for (const [state, outcome] of [
			[searching, 'unsatisfiable'],
			[checking, 'unique'],
			[
				solverReducer(solverReducer(ready, { type: 'next' }), {
					type: 'next',
				}),
				'exhausted',
			],
		] as const) {
			expect(
				solverReducer(state, { type: 'terminal', status: 'unsat' })
			).toMatchObject({ phase: outcome });
		}
	});

	it('preserves visible solutions but drops the hidden probe when cancelled', () => {
		const cancelled = solverReducer(ready, { type: 'cancel' });
		expect(cancelled).toMatchObject({
			solutions: [first],
			phase: 'cancelled',
			interrupted: 'ready',
		});
		expect(cancelled).not.toHaveProperty('cachedSecond');
		expect(solverReducer(cancelled, { type: 'reset' })).toEqual(
			initialSession
		);
	});

	it('does not infer uniqueness from an interrupted probe', () => {
		expect(solverReducer(checking, { type: 'cancel' })).toMatchObject({
			phase: 'cancelled',
			interrupted: 'uniqueness',
		});
		expect(
			solverReducer(checking, { type: 'terminal', status: 'unknown' })
		).toMatchObject({ phase: 'unknown', interrupted: 'uniqueness' });
		expect(
			solverReducer(checking, { type: 'error', message: 'failed' })
		).toMatchObject({
			phase: 'failed',
			interrupted: 'uniqueness',
			solutions: [first],
		});
	});
});
