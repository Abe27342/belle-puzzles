import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	PuzzlehuntModel,
	type IPuzzlehuntSession,
	type PuzzlehuntSessionState,
} from '@belle-puzzles/puzzlehunt-model/model';
import { loadExistingPuzzlehunt } from '@belle-puzzles/puzzlehunt-model/fluid';
import { createPuzzlehuntProvider } from '../puzzlehunt-provider.js';
import {
	applyHuntCommand,
	HuntCommandError,
	snowflake,
	type HuntDocumentClient,
	type HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';

vi.mock('../fluid/client.js', () => ({ makeFluidClient: vi.fn() }));
vi.mock('@belle-puzzles/puzzlehunt-model/fluid', () => ({
	loadExistingPuzzlehunt: vi.fn(),
}));

function documentFixture() {
	let snapshot: HuntSnapshot = {
		huntId: crypto.randomUUID(),
		guildId: snowflake('guild'),
		schemaVersion: 1,
		revision: 0,
		document: { name: 'HTTP hunt', configuration: {}, nodes: {} },
	};
	const documents = {
		read: vi.fn<HuntDocumentClient['read']>(async (scope) => ({
			...snapshot,
			...scope,
		})),
		submit: vi.fn<HuntDocumentClient['submit']>(async (_scope, request) => {
			snapshot = {
				...snapshot,
				revision: snapshot.revision + 1,
				document: applyHuntCommand(
					snapshot.document,
					request.command,
					Date.now()
				).document,
			};
			return {
				snapshot,
				receipt: {
					commandId: request.commandId,
					committedRevision: snapshot.revision,
				},
				replayed: false,
			};
		}),
	};
	return { documents, snapshot };
}

describe('HTTP model ownership', () => {
	function fixture() {
		const { documents, snapshot } = documentFixture();
		return {
			snapshot,
			address: {
				backend: 'postgres' as const,
				guildId: snapshot.guildId,
				huntId: snapshot.huntId,
			},
			documents,
			provider: createPuzzlehuntProvider(documents),
		};
	}

	it('shares concurrent initial loads and scopes cached models by guild and hunt', async () => {
		const { provider, address, snapshot, documents } = fixture();
		let release: () => void;
		documents.read.mockImplementationOnce(async () => {
			await new Promise<void>((resolve) => {
				release = resolve;
			});
			return snapshot;
		});
		const listener = vi.fn();
		const first = provider.getPuzzlehunt(address, listener);
		const second = provider.getPuzzlehunt(address, listener);
		expect(documents.read).toHaveBeenCalledOnce();
		release();
		const [a, b] = await Promise.all([first, second]);
		expect(a).toBe(b);
		expect(listener).not.toHaveBeenCalled();
		expect(
			await provider.getPuzzlehunt({
				...address,
				guildId: snowflake('other-guild'),
			})
		).not.toBe(a);
		expect(
			await provider.getPuzzlehunt({
				...address,
				huntId: crypto.randomUUID(),
			})
		).not.toBe(a);
		await provider.close();
	});

	it('keeps uncertain command IDs across inactivity and reports them on shutdown', async () => {
		const { provider, address, documents } = fixture();
		const model = await provider.getPuzzlehunt(address);
		documents.submit.mockRejectedValueOnce(new Error('Lost response'));
		model.addRound('Pending', '');
		const settlement = model.flush();
		await expect(settlement).rejects.toThrow(
			`uncertain for hunt ${address.huntId}`
		);
		const commandId = documents.submit.mock.calls[0][1].commandId;
		await expect(settlement).rejects.toThrow(commandId);
		vi.useFakeTimers();
		try {
			await vi.advanceTimersByTimeAsync(1000 * 60 * 11);
			await expect(provider.getPuzzlehunt(address)).rejects.toThrow(
				commandId
			);
			await expect(provider.close()).rejects.toMatchObject({
				errors: [
					expect.objectContaining({
						message: expect.stringContaining(commandId),
					}),
				],
			});
			expect(documents.submit).toHaveBeenCalledOnce();
			await expect(provider.getPuzzlehunt(address)).rejects.toThrow(
				'shutting down'
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it('refreshes after a definitive rejection instead of trapping the model on the last failed drain', async () => {
		const { provider, address, documents } = fixture();
		const model = await provider.getPuzzlehunt(address);
		documents.submit.mockRejectedValueOnce(
			new HuntCommandError('not-found', 'Concurrent deletion')
		);
		model.addRound('Rejected', '');
		await expect(model.flush()).rejects.toThrow(
			'Puzzlehunt changes failed.'
		);
		expect(await provider.getPuzzlehunt(address)).toBe(model);
		model.addRound('Next command', '');
		await model.flush();
		expect(Array.from(model.rounds, (round) => round.name)).toEqual([
			'Next command',
		]);
		await provider.close();
	});
});

describe('Puzzlehunt provider lifecycle', () => {
	const address = { backend: 'fluid' as const, fluidFileId: 'legacy-file' };
	let provider: ReturnType<typeof createPuzzlehuntProvider>;

	function sessionDouble(): IPuzzlehuntSession {
		const { documents, snapshot } = documentFixture();
		let state: PuzzlehuntSessionState = { status: 'open' };
		const listeners = new Set<(state: PuzzlehuntSessionState) => void>();
		return {
			puzzlehunt: new PuzzlehuntModel(documents, snapshot),
			get state() {
				return state;
			},
			subscribeLifecycle(listener) {
				listeners.add(listener);
				return () => listeners.delete(listener);
			},
			close() {
				state = { status: 'closed' };
				for (const listener of listeners) listener(state);
				listeners.clear();
			},
		};
	}

	beforeEach(() => {
		provider = createPuzzlehuntProvider();
		vi.mocked(loadExistingPuzzlehunt).mockReset();
	});

	afterEach(async () => {
		await provider.close();
		vi.restoreAllMocks();
	});

	it('closes a duplicate load and returns the cached live model', async () => {
		const first = sessionDouble();
		const duplicate = sessionDouble();
		vi.mocked(loadExistingPuzzlehunt)
			.mockResolvedValueOnce(first)
			.mockResolvedValueOnce(duplicate);
		const listener = vi.fn();
		const models = await Promise.all([
			provider.getPuzzlehunt(address, listener),
			provider.getPuzzlehunt(address, listener),
		]);
		expect(listener).toHaveBeenCalledOnce();
		expect(models[0]).toBe(first.puzzlehunt);
		expect(models[1]).toBe(first.puzzlehunt);
		expect(duplicate.state.status).toBe('closed');
		expect(first.state.status).toBe('open');
	});

	it('evicts a terminal session so subsequent requests load a new one', async () => {
		const first = sessionDouble();
		const replacement = sessionDouble();
		vi.mocked(loadExistingPuzzlehunt)
			.mockResolvedValueOnce(first)
			.mockResolvedValueOnce(replacement);
		await provider.getPuzzlehunt(address);
		first.close();
		expect(await provider.getPuzzlehunt(address)).toBe(
			replacement.puzzlehunt
		);
		expect(loadExistingPuzzlehunt).toHaveBeenCalledTimes(2);
	});

	it('closes the session when initial setup throws', async () => {
		const session = sessionDouble();
		vi.mocked(loadExistingPuzzlehunt).mockResolvedValueOnce(session);
		const error = new Error('Initial setup failed');
		await expect(
			provider.getPuzzlehunt(address, (puzzlehunt) => {
				puzzlehunt.addRound('Incomplete setup', '');
				throw error;
			})
		).rejects.toBe(error);
		expect(session.state.status).toBe('closed');
	});

	it('flushes before closing during inactivity cleanup', async () => {
		const session = sessionDouble();
		vi.mocked(loadExistingPuzzlehunt).mockResolvedValueOnce(session);
		const flush = vi.spyOn(session.puzzlehunt, 'flush');
		const close = vi.spyOn(session, 'close');
		const timers = vi.spyOn(globalThis, 'setTimeout');
		await provider.getPuzzlehunt(address);
		const index = timers.mock.calls.findIndex(
			([, delay]) => delay === 1000 * 60 * 10
		);
		expect(index).toBeGreaterThanOrEqual(0);
		clearTimeout(timers.mock.results[index].value);
		timers.mock.calls[index][0]();
		expect(flush).toHaveBeenCalledOnce();
		expect(close).not.toHaveBeenCalled();
		await vi.waitFor(() => {
			expect(close).toHaveBeenCalledOnce();
			expect(session.state.status).toBe('closed');
		});
	});

	it('reports a flush rejection and still closes during inactivity cleanup', async () => {
		const session = sessionDouble();
		vi.mocked(loadExistingPuzzlehunt).mockResolvedValueOnce(session);
		const error = new Error('Save failed during flush');
		vi.spyOn(session.puzzlehunt, 'flush').mockRejectedValueOnce(error);
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const timers = vi.spyOn(globalThis, 'setTimeout');
		await provider.getPuzzlehunt(address);
		const index = timers.mock.calls.findIndex(
			([, delay]) => delay === 1000 * 60 * 10
		);
		expect(index).toBeGreaterThanOrEqual(0);
		clearTimeout(timers.mock.results[index].value);
		timers.mock.calls[index][0]();
		await vi.waitFor(() => {
			expect(log).toHaveBeenCalledWith(
				`Failed to save puzzlehunt ${address.fluidFileId}.`,
				error
			);
			expect(session.state.status).toBe('closed');
		});
	});
});
