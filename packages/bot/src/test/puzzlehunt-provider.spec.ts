import { describe, expect, it, vi } from 'vitest';
import { createPuzzlehuntProvider } from '../puzzlehunt-provider.js';
import { HttpHuntDocumentClient } from '@belle-puzzles/puzzlehunt-model/http';
import {
	applyHuntCommand,
	HuntCommandError,
	snowflake,
	type HuntDocumentClient,
	type HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';

function documentFixture() {
	let snapshot: HuntSnapshot = {
		huntId: crypto.randomUUID(),
		guildId: snowflake('guild'),
		schemaVersion: 1,
		revision: 0,
		document: { name: 'HTTP hunt', configuration: {}, nodes: {} },
	};
	const documents = {
		readActive: vi.fn(async (guildId: string) => ({
			...snapshot,
			guildId: snowflake(guildId),
		})),
		forgetSnapshot: vi.fn(),
		syncModel: vi.fn<HttpHuntDocumentClient['syncModel']>(() => {
			let finish: () => void;
			const done = new Promise<void>((resolve) => {
				finish = resolve;
			});
			return { done, close: vi.fn(() => finish()), reconnect: vi.fn() };
		}),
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
		const onError = vi.fn();
		return {
			snapshot,
			address: {
				guildId: snapshot.guildId,
				huntId: snapshot.huntId,
			},
			documents,
			onError,
			provider: createPuzzlehuntProvider(documents, onError),
		};
	}

	it('shares an active discovery and reuses it for subsequent polls and commands without a preparatory read', async () => {
		const { provider, address, documents } = fixture();
		const [first, second] = await Promise.all([
			provider.getActivePuzzlehunt(address.guildId),
			provider.getActivePuzzlehunt(address.guildId),
		]);
		expect(first).toBe(second);
		expect(await provider.getActivePuzzlehunt(address.guildId)).toBe(first);
		const commandModel = await provider.getPuzzlehunt(address);
		expect(commandModel).toBe(first);
		commandModel.addRound('New round', '');
		await commandModel.flush();
		expect(documents.submit).toHaveBeenCalledOnce();
		expect(documents.readActive).toHaveBeenCalledOnce();
		expect(documents.read).not.toHaveBeenCalled();
		expect(documents.syncModel).toHaveBeenCalledExactlyOnceWith(
			first,
			expect.objectContaining({ onError: expect.any(Function) })
		);
		await provider.close();
	});

	it('publishes the committed command, not the initial or optimistic state', async () => {
		const { provider, address, documents, snapshot } = fixture();
		const listener = vi.fn();
		provider.subscribeCommitted(listener);
		const model = await provider.getPuzzlehunt(address);
		model.addRound('New round', '');
		expect(listener).not.toHaveBeenCalled();
		await model.flush();
		const { snapshot: committed } = await documents.submit.mock.results[0]
			.value;
		expect(listener.mock.calls).toEqual([[snapshot, committed]]);
		await provider.close();
	});

	it('publishes stream refreshes per hunt, skipping unchanged revisions and unsubscribed listeners', async () => {
		const { provider, documents, address } = fixture();
		const active = await provider.getActivePuzzlehunt(address.guildId);
		const first = active.committedSnapshot;
		const second = { ...first, revision: 3 };
		documents.read.mockResolvedValueOnce(second);
		await active.refresh(3);

		const listener = vi.fn();
		const unsubscribe = provider.subscribeCommitted(listener);
		const other = await provider.getHuntModel({
			...address,
			huntId: crypto.randomUUID(),
		});
		const otherFirst = other.committedSnapshot;
		documents.read.mockResolvedValueOnce({ ...second });
		await active.refresh();
		expect(listener).not.toHaveBeenCalled();

		const otherNext = { ...otherFirst, revision: 1 };
		documents.read.mockResolvedValueOnce(otherNext);
		await other.refresh(1);
		const third = { ...second, revision: 4 };
		documents.read.mockResolvedValueOnce(third);
		await active.refresh(4);
		expect(listener.mock.calls).toEqual([
			[otherFirst, otherNext],
			[second, third],
		]);

		unsubscribe();
		documents.read.mockResolvedValueOnce({ ...third, revision: 5 });
		await active.refresh(5);
		expect(listener).toHaveBeenCalledTimes(2);
		await provider.close();
	});

	it('lets an older lookup finish without replacing the new active selection', async () => {
		const { provider, address, documents, snapshot } = fixture();
		const other = await provider.getActivePuzzlehunt('other');
		let resolve: (snapshot: HuntSnapshot) => void;
		documents.readActive.mockImplementationOnce(
			() =>
				new Promise((r) => {
					resolve = r;
				})
		);
		const before = provider.getActivePuzzlehunt(address.guildId);
		provider.invalidateActive(address.guildId);
		const selected = { ...snapshot, huntId: crypto.randomUUID() };
		documents.readActive.mockResolvedValueOnce(selected);
		const model = await provider.getActivePuzzlehunt(address.guildId);
		resolve(snapshot);
		const old = await before;
		expect(old.committedSnapshot).toBe(snapshot);
		expect(await provider.getActivePuzzlehunt(address.guildId)).toBe(model);
		expect(model.committedSnapshot).toBe(selected);
		expect(await provider.getActivePuzzlehunt('other')).toBe(other);
		expect(documents.readActive).toHaveBeenCalledTimes(3);
		provider.invalidateActive();
		expect(await provider.getActivePuzzlehunt('other')).toBe(other);
		expect(await provider.getActivePuzzlehunt(address.guildId)).toBe(old);
		expect(await provider.getPuzzlehunt(selected)).toBe(model);
		expect(documents.syncModel).toHaveBeenCalledTimes(3);
		expect(documents.read).not.toHaveBeenCalled();
		await provider.close();
	});

	it('does not discard a new selection when an invalidated lookup fails', async () => {
		const { provider, address, documents } = fixture();
		let reject!: (error: Error) => void;
		const lookup = new Promise<HuntSnapshot>((_, fail) => {
			reject = fail;
		});
		documents.readActive.mockReturnValueOnce(lookup);
		const before = provider.getActivePuzzlehunt(address.guildId);
		provider.invalidateActive(address.guildId);
		const current = await provider.getActivePuzzlehunt(address.guildId);
		const error = new Error('Old lookup failed.');
		reject(error);
		await expect(before).rejects.toBe(error);
		expect(await provider.getActivePuzzlehunt(address.guildId)).toBe(
			current
		);
		expect(documents.readActive).toHaveBeenCalledTimes(2);
		await provider.close();
	});

	it('keeps the current hunt warm when a previously active hunt is evicted', async () => {
		const { provider, address, documents, snapshot } = fixture();
		await provider.getActivePuzzlehunt(address.guildId);
		const previousStream = documents.syncModel.mock.results[0].value;
		provider.invalidateActive(address.guildId);
		documents.readActive.mockResolvedValueOnce({
			...snapshot,
			huntId: crypto.randomUUID(),
		});
		const current = await provider.getActivePuzzlehunt(address.guildId);
		previousStream.close();
		await previousStream.done;
		expect(await provider.getActivePuzzlehunt(address.guildId)).toBe(
			current
		);
		expect(documents.readActive).toHaveBeenCalledTimes(2);
		expect(documents.read).not.toHaveBeenCalled();
		await provider.close();
	});

	it('renews idle lifetime on use, but not on stream refresh; proactively closes and drops expired entries', async () => {
		vi.useFakeTimers();
		const { provider, address, documents, snapshot } = fixture();
		try {
			const model = await provider.getActivePuzzlehunt(address.guildId);
			const stream = documents.syncModel.mock.results[0].value;
			await vi.advanceTimersByTimeAsync(10 * 60000);
			expect(await provider.getPuzzlehunt(address)).toBe(model);
			await vi.advanceTimersByTimeAsync(10 * 60000);
			documents.read.mockResolvedValueOnce({ ...snapshot, revision: 1 });
			await model.refresh(1);
			expect(stream.close).not.toHaveBeenCalled();
			await vi.advanceTimersByTimeAsync(5 * 60000);
			expect(stream.close).toHaveBeenCalledOnce();
			expect(documents.forgetSnapshot).toHaveBeenCalledWith(address);
			expect(() => model.addRound('Retired', '')).toThrow(
				'no longer cached'
			);
			expect(
				await provider.getActivePuzzlehunt(address.guildId)
			).not.toBe(model);
			expect(documents.readActive).toHaveBeenCalledTimes(2);
		} finally {
			await provider.close();
			vi.useRealTimers();
		}
	});

	it('evicts the least recently used unpinned hunt at capacity and releases its stream and selection', async () => {
		const { provider, documents } = fixture();
		const first = await provider.getActivePuzzlehunt('guild-0');
		const second = await provider.getActivePuzzlehunt('guild-1');
		for (let i = 2; i < 16; i++) {
			await provider.getActivePuzzlehunt(`guild-${i}`);
		}
		expect(await provider.getPuzzlehunt(first.committedSnapshot)).toBe(
			first
		);
		await provider.getActivePuzzlehunt('guild-16');
		expect(
			documents.syncModel.mock.results[0].value.close
		).not.toHaveBeenCalled();
		expect(
			documents.syncModel.mock.results[1].value.close
		).toHaveBeenCalledOnce();
		expect(await provider.getActivePuzzlehunt('guild-1')).not.toBe(second);
		expect(await provider.getActivePuzzlehunt('guild-0')).toBe(first);
		await provider.close();
	});

	it('bounds the number of cached models, not the number of simultaneous reads', async () => {
		const { provider, address, documents, snapshot } = fixture();
		let resolve: () => void;
		const gate = new Promise<void>((r) => {
			resolve = r;
		});
		documents.read.mockImplementation(async (scope) => {
			await gate;
			return { ...snapshot, ...scope };
		});
		const pending = Promise.all(
			Array.from({ length: 17 }, () =>
				provider.getPuzzlehunt({
					...address,
					huntId: crypto.randomUUID(),
				})
			)
		);
		expect(documents.read).toHaveBeenCalledTimes(17);
		expect(documents.syncModel).not.toHaveBeenCalled();
		resolve();
		await pending;
		const streams = documents.syncModel.mock.results.map(
			({ value }) => value
		);
		expect(streams).toHaveLength(17);
		expect(documents.forgetSnapshot).toHaveBeenCalledOnce();
		expect(streams[0].close).toHaveBeenCalledOnce();
		for (const stream of streams.slice(1)) {
			expect(stream.close).not.toHaveBeenCalled();
		}
		await provider.close();
		for (const stream of streams) {
			expect(stream.close).toHaveBeenCalledOnce();
		}
	});

	it('refuses a new model while every slot has a write in flight', async () => {
		const { provider, documents } = fixture();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const save = documents.submit.getMockImplementation()!;
		documents.submit.mockImplementation(async (scope, request) => {
			await gate;
			const result = await save(scope, request);
			return { ...result, snapshot: { ...result.snapshot, ...scope } };
		});
		try {
			for (let i = 0; i < 16; i++) {
				const model = await provider.getActivePuzzlehunt(`guild-${i}`);
				model.addRound('Pending', '');
			}
			await expect(
				provider.getActivePuzzlehunt('overflow')
			).rejects.toThrow('cache is full');
			const streams = documents.syncModel.mock.results.map(
				({ value }) => value
			);
			for (const stream of streams.slice(0, 16)) {
				expect(stream.close).not.toHaveBeenCalled();
			}
			expect(streams[16].close).toHaveBeenCalledOnce();
			const first = await provider.getActivePuzzlehunt('guild-0');
			expect(first.pendingChanges[0].status).toBe('pending');
			release();
			await first.flush();
			expect(await provider.getActivePuzzlehunt('guild-0')).toBe(first);
		} finally {
			release();
			await provider.close();
		}
	});

	it('shares concurrent initial loads and scopes cached models by guild and hunt', async () => {
		const { provider, address, snapshot, documents } = fixture();
		let release: () => void;
		documents.read.mockImplementationOnce(async () => {
			await new Promise<void>((resolve) => {
				release = resolve;
			});
			return snapshot;
		});
		const first = provider.getPuzzlehunt(address);
		const second = provider.getHuntModel(address);
		expect(documents.read).toHaveBeenCalledOnce();
		release();
		const [a, b] = await Promise.all([first, second]);
		expect(a).toBe(b);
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

	it('retires only the uncertain model even before flush and abandons unsent edits', async () => {
		const { provider, address, documents, onError } = fixture();
		const model = await provider.getActivePuzzlehunt(address.guildId);
		const stream = documents.syncModel.mock.results[0].value;
		const otherScope = { ...address, huntId: crypto.randomUUID() };
		const other = await provider.getHuntModel(otherScope);
		const cause = new Error('Connection failed before save');
		documents.submit.mockRejectedValueOnce(cause);
		model.addRound('First', '');
		model.addRound('Queued', '');
		const [first, queued] = model.pendingChanges.map(
			({ request }) => request.commandId
		);

		await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
		const failure = {
			cause,
			message: expect.stringContaining(`command ${first}.`),
		};
		expect(onError).toHaveBeenCalledWith(
			expect.objectContaining(failure),
			address
		);
		expect(onError.mock.calls[0][0].message).toContain(
			`not sent: ${queued}`
		);
		expect(stream.close).toHaveBeenCalledOnce();
		expect(documents.forgetSnapshot).toHaveBeenCalledExactlyOnceWith(
			address
		);
		expect(await provider.getHuntModel(otherScope)).toBe(other);
		const fresh = await provider.getActivePuzzlehunt(address.guildId);
		expect(fresh).not.toBe(model);
		expect(documents.readActive).toHaveBeenCalledTimes(2);
		expect(fresh.rounds).toHaveLength(0);

		await expect(model.flush()).rejects.toMatchObject(failure);
		await expect(model.retryPending()).rejects.toMatchObject(failure);
		expect(() => model.addRound('Stale', '')).toThrow('no longer cached');
		expect(await provider.getPuzzlehunt(address)).toBe(fresh);
		expect(documents.submit).toHaveBeenCalledOnce();
		fresh.addRound('New request', '');
		await fresh.flush();
		expect(fresh.rounds.map(({ name }) => name)).toEqual(['New request']);
		expect(documents.submit).toHaveBeenCalledTimes(2);
		await provider.close();
	});

	it('allows another command after a definitive rejection instead of trapping the model on the last failed drain', async () => {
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
	it('allows a new load after an initial read failure', async () => {
		const { provider, address, documents } = fixture();
		const error = new Error('Service unavailable');
		documents.read.mockRejectedValueOnce(error);
		await expect(provider.getPuzzlehunt(address)).rejects.toBe(error);
		const model = await provider.getPuzzlehunt(address);
		expect(model.guildId).toBe(address.guildId);
		await provider.close();
	});

	it('propagates active discovery errors unchanged and allows a later load', async () => {
		const { provider, address, documents } = fixture();
		const error = new HuntCommandError('not-found', 'No active hunt.');
		documents.readActive.mockRejectedValueOnce(error);
		await expect(
			provider.getActivePuzzlehunt(address.guildId)
		).rejects.toBe(error);
		expect(
			(await provider.getActivePuzzlehunt(address.guildId)).guildId
		).toBe(address.guildId);
		await provider.close();
	});

	it.each(['direct', 'HTTP'])(
		'rejects a different guild from %s discovery as a conflict without caching it',
		async (transport) => {
			const { provider, address, documents, snapshot } = fixture();
			const foreign = { ...snapshot, guildId: snowflake('other') };
			const http = new HttpHuntDocumentClient({
				baseUrl: 'https://service.example.test',
				getToken: () => 'test',
				fetch: async () => Response.json(foreign),
			});
			documents.readActive.mockImplementationOnce((guildId) =>
				transport === 'HTTP'
					? http.readActive(guildId)
					: Promise.resolve(foreign)
			);
			const selection = provider.getActivePuzzlehunt(address.guildId);
			await expect(selection).rejects.toBeInstanceOf(HuntCommandError);
			await expect(selection).rejects.toMatchObject({ code: 'conflict' });
			expect(documents.syncModel).not.toHaveBeenCalled();
			expect(
				(await provider.getActivePuzzlehunt(address.guildId)).guildId
			).toBe(address.guildId);
			await provider.close();
		}
	);

	it('does not keep returning a warm model after its stream has stopped', async () => {
		const { provider, address, documents } = fixture();
		const listener = vi.fn();
		provider.subscribeCommitted(listener);
		const first = await provider.getActivePuzzlehunt(address.guildId);
		const stream = documents.syncModel.mock.results[0].value;
		stream.close();
		await stream.done;
		const reopened = await provider.getActivePuzzlehunt(address.guildId);
		expect(reopened).not.toBe(first);
		const next = { ...reopened.committedSnapshot, revision: 1 };
		documents.read.mockResolvedValue(next);
		await first.refresh(1);
		expect(listener).not.toHaveBeenCalled();
		const baseline = reopened.committedSnapshot;
		await reopened.refresh(1);
		expect(listener.mock.calls).toEqual([[baseline, next]]);
		expect(documents.readActive).toHaveBeenCalledTimes(2);
		await provider.close();
	});
});
