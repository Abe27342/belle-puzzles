import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SolverRequest } from './protocol';

const mocks = vi.hoisted(() => ({
	nextSolution: vi.fn(),
	render: vi.fn(),
}));

vi.mock('@belle-puzzles/solver', async (importOriginal) => ({
	...(await importOriginal<typeof import('@belle-puzzles/solver')>()),
	isPuzzleType: (type: string) => type === 'Sudoku',
	puzzleTypes: {
		Sudoku: {
			parser: {
				fromText: () => ({ grid: {} }),
			},
		},
	},
	renderCartesianGrid: mocks.render,
}));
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
		output: {},
	});
	mocks.render.mockReset().mockReturnValue('grid');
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
		output: {},
		scene,
	});
	await scope.onmessage(
		new MessageEvent('message', {
			data: { type: 'start', puzzleType: 'Sudoku', text: 'example' },
		})
	);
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
			mocks.render.mockImplementation(() => {
				throw error;
			});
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
		await scope.onmessage(
			new MessageEvent('message', {
				data: { type: 'start', puzzleType: 'Sudoku', text: 'example' },
			})
		);
		expect(log).toHaveBeenCalledExactlyOnceWith(error);
		expect(scope.postMessage).toHaveBeenCalledWith({
			type: 'error',
			stage,
			message: error.message,
		});
	}
);
