// @vitest-environment node
import { afterAll, expect, it, vi } from 'vitest';
import { shutdownSolverRuntime } from '@belle-puzzles/solver/runtime';
import type { SolverRequest, SolverResponse } from './protocol';

afterAll(shutdownSolverRuntime);

it('reports invalid lines and enumerates the unique SEND + MORE solution through the worker', async ({
	onTestFinished,
}) => {
	const scope: {
		onmessage?: (event: MessageEvent<SolverRequest>) => Promise<void>;
		postMessage: (response: SolverResponse) => void;
	} = { postMessage: vi.fn() };
	vi.stubGlobal('self', scope);
	onTestFinished(() => {
		vi.unstubAllGlobals();
	});
	await import('./solver.worker');
	async function request(data: SolverRequest) {
		await scope.onmessage!(new MessageEvent('message', { data }));
	}
	const puzzleType = 'Verbal Arithmetic';
	await request({ type: 'start', puzzleType, text: 'A B\nA =\nC' });
	expect(scope.postMessage).toHaveBeenLastCalledWith({
		type: 'error',
		stage: 'parse',
		message: expect.stringMatching(
			/Line 1, column 3:[\s\S]*Line 2, column 4:/
		),
	});
	await request({ type: 'start', puzzleType, text: 'SEND + MORE = MONEY' });
	expect(scope.postMessage).toHaveBeenLastCalledWith({
		type: 'solution',
		output: `Assignments:
O = 0
M = 1
Y = 2
E = 5
N = 6
D = 7
R = 8
S = 9

Equations:
((9567 + 1085) = 10652)`,
	});
	await request({ type: 'next' });
	expect(scope.postMessage).toHaveBeenLastCalledWith({
		type: 'terminal',
		status: 'unsat',
	});
});
