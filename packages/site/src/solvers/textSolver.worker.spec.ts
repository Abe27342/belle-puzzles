// @vitest-environment node
import { afterAll, expect, it, vi } from 'vitest';
import { constant, registerPuzzle } from '@belle-puzzles/solver';
import { shutdownSolverRuntime } from '@belle-puzzles/solver/runtime';
import type { SolverRequest, SolverResponse } from './protocol';

afterAll(shutdownSolverRuntime);

it('delivers text puzzle diagnostics, build failures, and plain-text solutions through the worker', async ({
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
		type: 'error',
		stage: 'build',
		message: 'Verbal arithmetic constraints are not implemented yet.',
	});

	// The scaffold deliberately can't solve yet; exercise successful output
	// with a separate fixture rather than giving it dummy constraints.
	registerPuzzle({
		name: 'Text fixture',
		gridFormat: 'plain-text',
		instructions: 'Echo the input.',
		parser: {
			example: 'hello',
			fromText: (text) => ({
				build: () => ({
					keyAssignments: [],
					output: constant(text),
					decodeSolution: (_model, output) => output,
				}),
			}),
		},
	});
	await request({ type: 'start', puzzleType: 'Text fixture', text: 'hello' });
	expect(scope.postMessage).toHaveBeenLastCalledWith({
		type: 'solution',
		output: 'hello',
	});
	await request({ type: 'next' });
	expect(scope.postMessage).toHaveBeenLastCalledWith({
		type: 'terminal',
		status: 'unsat',
	});
});
