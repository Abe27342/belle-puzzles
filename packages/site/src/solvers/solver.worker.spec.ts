import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SudokuPuzzle } from '@belle-puzzles/solver';
import type { SolverRequest } from './protocol';

const mocks = vi.hoisted(() => ({
	nextSolution: vi.fn(),
}));

const start = {
	type: 'start',
	puzzleType: 'Sudoku',
	text: SudokuPuzzle.example,
} satisfies SolverRequest;

vi.mock('@belle-puzzles/solver/runtime', () => ({
	SolverSession: class {
		nextSolution = mocks.nextSolution;
	},
	shutdownSolverRuntime: vi.fn(),
}));

beforeEach(() => {
	vi.resetModules();
	mocks.nextSolution.mockReset().mockResolvedValue({
		status: 'sat',
		output: 'grid',
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it('sends the original text output with an optional scene for each solution', async () => {
	const scope: {
		postMessage: ReturnType<typeof vi.fn>;
		onmessage?: (event: MessageEvent<SolverRequest>) => Promise<void>;
	} = { postMessage: vi.fn() };
	vi.stubGlobal('self', scope);
	await import('./solver.worker');
	const scene = { type: 'square', faceWidth: 1, faceHeight: 1, marks: [] };
	mocks.nextSolution.mockResolvedValueOnce({
		status: 'sat',
		output: 'grid',
		scene,
	});
	await scope.onmessage(new MessageEvent('message', { data: start }));
	await scope.onmessage(
		new MessageEvent('message', { data: { type: 'next' } })
	);
	expect(scope.postMessage.mock.calls).toStrictEqual([
		[{ type: 'solution', output: 'grid', scene }],
		[{ type: 'solution', output: 'grid' }],
	]);
});

it.each(['solve', 'render'] as const)(
	'logs the original %s exception before sending its message to the client',
	async (stage) => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		const error = new Error(`Internal ${stage} failure`);
		if (stage === 'solve') {
			mocks.nextSolution.mockRejectedValue(error);
		} else {
			const { SolverRenderError } = await import('@belle-puzzles/solver');
			mocks.nextSolution.mockRejectedValue(new SolverRenderError(error));
		}
		const scope: {
			postMessage: ReturnType<typeof vi.fn>;
			onmessage?: (event: MessageEvent<SolverRequest>) => Promise<void>;
		} = { postMessage: vi.fn() };
		vi.stubGlobal('self', scope);
		await import('./solver.worker');
		if (!scope.onmessage) {
			throw new Error('Worker handler was not installed');
		}
		await scope.onmessage(new MessageEvent('message', { data: start }));
		expect(log).toHaveBeenCalledExactlyOnceWith(error);
		expect(scope.postMessage).toHaveBeenCalledWith({
			type: 'error',
			stage,
			message: error.message,
		});
	}
);
