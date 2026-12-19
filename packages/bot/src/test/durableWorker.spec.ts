import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from 'vitest';
import { ChannelType, PermissionsBitField } from 'discord.js';
import { Client } from 'pg';
import {
	snowflake,
	type HuntCommand,
	type HuntScope,
	type HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';
import {
	PostgresHuntChangeFeed,
	PostgresHuntIntegrationStore,
} from '@belle-puzzles/puzzlehunt-model/postgres';
import { startLocalPostgres } from '@belle-puzzles/puzzlehunt-model/testing/postgres';
import type { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import { createPuzzlehuntProvider } from '../puzzlehunt-provider.js';
import { MockDiscord } from './mockDiscord.js';
import {
	createDurableIntegrationWorker,
	maxConcurrentSheetJobs,
	type DurableIntegrationWorker,
	type DurableIntegrationWorkerOptions,
} from '../sync/durableWorker.js';

vi.mock('../integrations/google.js');
vi.hoisted(() => vi.stubEnv('CLIENT_ID', '12345'));

let database: Awaited<ReturnType<typeof startLocalPostgres>>;
let integrations: PostgresHuntIntegrationStore;
let discord: MockDiscord;
let scope: HuntScope;
let rootId: string;
let roundId: string;
let puzzleId: string;
let createSheet: ReturnType<
	typeof vi.fn<DurableIntegrationWorkerOptions['createSheet']>
>;
let errors: Error[];
type TestWorker = DurableIntegrationWorker & {
	models: ReturnType<typeof createPuzzlehuntProvider>;
};
let workers: TestWorker[];
const openModels = new Set<PuzzlehuntModel>();
let deliverCompletion: (snapshot: HuntSnapshot) => Promise<void>;

class NotifyingIntegrationStore extends PostgresHuntIntegrationStore {
	override async completeJob(
		...args: Parameters<PostgresHuntIntegrationStore['completeJob']>
	) {
		const result = await super.completeJob(...args);
		await deliverCompletion(result.snapshot);
		return result;
	}
}

beforeAll(async () => {
	database = await startLocalPostgres(1);
}, 60000);
afterAll(async () => {
	vi.unstubAllEnvs();
	await database?.close();
}, 30000);
beforeEach(async () => {
	await database.reset();
	discord = new MockDiscord();
	deliverCompletion = refreshOpenModels;
	integrations = new NotifyingIntegrationStore(database.pool);
	errors = [];
	workers = [];
	let sheets = 0;
	createSheet = vi.fn(async () => `sheet-${++sheets}`);
});
afterEach(async () => {
	try {
		await Promise.all(workers.map(stopWorker));
	} finally {
		vi.restoreAllMocks();
	}
});

async function seedHunt(withLogs: boolean) {
	const guild = discord.getGuild();
	const index = await guild.channels.create({
		name: 'Index',
		type: ChannelType.GuildCategory,
	});
	const role = await guild.roles.create({ name: 'All puzzles' });
	const logs = withLogs
		? await guild.channels.create({ name: 'Log' })
		: undefined;
	scope = await database.store.create(guild.id, {
		name: 'Durable hunt',
		configuration: {
			googleFolderId: 'folder',
			indexId: snowflake(index.id),
			allPuzzlesRoleId: snowflake(role.id),
			loggingChannelIds: logs && {
				puzzleAdd: snowflake(logs.id),
				puzzleSolve: snowflake(logs.id),
				puzzleStatusUpdate: snowflake(logs.id),
			},
		},
	});
	rootId = crypto.randomUUID();
	roundId = crypto.randomUUID();
	puzzleId = crypto.randomUUID();
	await submit({
		type: 'add',
		nodes: [
			{ id: rootId, type: 'round', name: 'Root', url: '' },
			{
				id: roundId,
				type: 'round',
				name: 'Round',
				url: '',
				parentId: rootId,
			},
			{
				id: puzzleId,
				type: 'puzzle',
				name: 'Puzzle',
				url: '',
				parentId: roundId,
			},
		],
	});
}

async function submit(command: HuntCommand, hunt = scope): Promise<void> {
	const { snapshot } = await database.store.submit(hunt, {
		commandId: crypto.randomUUID(),
		command,
	});
	await refreshOpenModels(snapshot);
}

// Model SSE and the worker's durable LISTEN hints are independent in production.
// Deliver incoming changes deterministically, without ever opening a cold model.
async function refreshOpenModels({ guildId, huntId, revision }: HuntSnapshot) {
	await Promise.all(
		[...openModels]
			.filter(
				({ committedSnapshot }) =>
					committedSnapshot.guildId === guildId &&
					committedSnapshot.huntId === huntId
			)
			.map((model) => model.refresh(revision))
	);
}

/** Hold the sheet copies from a single batch add until the test releases each one. */
async function queueSheetBatch(count: number) {
	const nodes = Array.from({ length: count }, (_, i) => ({
		id: crypto.randomUUID(),
		type: 'puzzle' as const,
		name: `Batch ${i}`,
		url: '',
		parentId: roundId,
	}));
	await submit({ type: 'add', nodes });
	const copies = new Map<
		string,
		{ finish(): void; fail(error: Error): void }
	>();
	let holding = true;
	createSheet.mockClear().mockImplementation(async (name) => {
		if (holding) {
			await new Promise<void>((finish, fail) =>
				copies.set(name, { finish, fail })
			);
		}
		return `sheet-${name}`;
	});
	return {
		nodes,
		copies,
		releaseAll() {
			holding = false;
			for (const copy of copies.values()) {
				copy.finish();
			}
		},
	};
}

function worker(
	overrides: Partial<DurableIntegrationWorkerOptions> = {}
): TestWorker {
	const models = createPuzzlehuntProvider(
		{
			read: (hunt) => database.store.read(hunt),
			readActive: (guildId) => database.store.readActive(guildId),
			submit: (hunt, request) => database.store.submit(hunt, request),
			syncModel(model) {
				openModels.add(model);
				let end!: () => void;
				const done = new Promise<void>((resolve) => {
					end = resolve;
				});
				return {
					done,
					reconnect() {},
					close() {
						openModels.delete(model);
						end();
					},
				};
			},
		},
		(error) => errors.push(error)
	);
	const instance = createDurableIntegrationWorker({
		integrations,
		models,
		documents: database.store,
		authorizedGuildIds: () => [scope.guildId],
		getGuild: () => discord.getGuild(),
		onError: (error) => errors.push(error),
		createSheet,
		retryBaseMs: 10000,
		...overrides,
	});
	const fixture = Object.assign(instance, { models });
	workers.push(fixture);
	return fixture;
}

async function stopWorker(instance: TestWorker) {
	await instance.stop();
	await instance.models.close?.();
}

async function runOnce(overrides?: Partial<DurableIntegrationWorkerOptions>) {
	const instance = worker(overrides);
	try {
		await instance.reconcile();
	} finally {
		await stopWorker(instance);
	}
}

async function makeDue(): Promise<void> {
	await database.pool.query(
		"UPDATE integration_jobs SET available_at = now() - interval '1 second'"
	);
	await database.pool.query(
		"UPDATE integration_events SET available_at = now() - interval '1 second'"
	);
}

function messages(): string[] {
	return [...discord.serverState.messages.values()]
		.flat()
		.map((message) => message.content)
		.filter(Boolean);
}

function createChangeFeed(wake: (scope: HuntScope) => void) {
	return new PostgresHuntChangeFeed(
		() => new Client(database.pool.options),
		(error) =>
			errors.push(
				error instanceof Error ? error : new Error(String(error))
			),
		wake
	);
}

it('completes puzzle add, status and solve events without sending or retrying when log channels are absent', async () => {
	await seedHunt(false);
	await submit({
		type: 'set-property',
		nodeId: puzzleId,
		property: 'status',
		value: 'Working',
	});
	await submit({
		type: 'set-property',
		nodeId: puzzleId,
		property: 'answer',
		value: 'ANSWER',
	});
	await worker().reconcile();
	const { rows } = await database.pool.query(
		`SELECT payload->'event'->>'type' AS type, attempts,
		        delivered_at IS NOT NULL AS delivered, message_id IS NOT NULL AS sent,
		        last_error IS NOT NULL AS failed
		 FROM integration_events WHERE hunt_id = $1 AND payload->'event'->'node'->>'id' = $2
		 ORDER BY revision, ordinal`,
		[scope.huntId, puzzleId]
	);
	expect(rows).toEqual(
		['node-added', 'puzzle-status-updated', 'puzzle-solved'].map(
			(type) => ({
				type,
				attempts: 1,
				delivered: true,
				sent: false,
				failed: false,
			})
		)
	);
	expect(messages()).toEqual([]);
	expect(errors).toEqual([]);
});

describe('Durable integration worker', () => {
	beforeEach(() => seedHunt(true));

	it('scans newly routed guilds and stops discovering them after removal', async () => {
		let routed: string[] = [];
		const discover = vi.spyOn(integrations, 'discover');
		const instance = worker({ authorizedGuildIds: () => routed });
		await instance.start();
		expect(discover).not.toHaveBeenCalled();

		routed = [scope.guildId];
		await instance.reconcile();
		expect(discover).toHaveBeenCalledOnce();
		expect(createSheet).toHaveBeenCalledOnce();

		routed = [];
		await instance.reconcile();
		expect(discover).toHaveBeenCalledOnce();
		expect(errors).toEqual([]);
	});

	it('checks current routing both when a hint arrives and when it runs', async () => {
		let routed: string[] = [];
		let wake!: (scope: HuntScope) => void;
		const due = vi.spyOn(integrations, 'dueJobs');
		// Empty scans let reconcile drain preceding hints without doing any work of its own.
		vi.spyOn(integrations, 'discover').mockResolvedValue([]);
		const instance = worker({
			authorizedGuildIds: () => routed,
			createChangeFeed: (notify) => {
				wake = notify;
				return { start: async () => {}, close: async () => {} };
			},
		});

		await instance.start();

		wake(scope);
		routed = [scope.guildId];
		await instance.reconcile();
		expect(due).not.toHaveBeenCalled();

		wake(scope);
		routed = [];
		await instance.reconcile();
		expect(due).not.toHaveBeenCalled();

		routed = [scope.guildId];
		wake(scope);
		await instance.reconcile();
		expect(due).toHaveBeenCalledOnce();
		expect(createSheet).toHaveBeenCalledOnce();
		expect(errors).toEqual([]);
	});

	it('ignores a late commit hint after deleting an inactive hunt', async () => {
		let wake!: (scope: HuntScope) => void;
		const instance = worker({
			createChangeFeed: (notify) => {
				wake = notify;
				return { start: async () => {}, close: async () => {} };
			},
		});
		await instance.start();
		await database.store.create(scope.guildId, { name: 'Current hunt' });
		await instance.deleteHunt(scope);
		wake(scope);
		await instance.reconcile();
		expect(errors).toEqual([]);
	});

	it('provisions a committed round from LISTEN without a poll or manual reconcile', async () => {
		await runOnce(); // Leave no pending seed jobs or cached models at startup.
		const getGuild = vi.fn((_guildId: string) => discord.getGuild());
		const instance = worker({
			intervalMs: 2_147_483_647,
			getGuild,
			createChangeFeed,
		});
		await instance.start();
		const id = crypto.randomUUID();
		const other = await database.store.create('other-guild', {
			name: 'Not routed here',
		});
		for (const hunt of [other, scope]) {
			await submit(
				{
					type: 'add',
					nodes: [{ id, type: 'round', name: 'Next round', url: '' }],
				},
				hunt
			);
		}
		await vi.waitFor(
			async () => {
				expect(
					(await database.store.read(scope)).document.nodes[id]
						.discord
				).toBeDefined();
			},
			{ timeout: 3000 }
		);
		expect(
			(await database.store.read(other)).document.nodes[id].discord
		).toBeUndefined();
		expect(getGuild).not.toHaveBeenCalledWith(other.guildId);
		expect(errors).toEqual([]);
	});

	it('coalesces hints during a pass without missing the next commit', async () => {
		let wake: (scope: HuntScope) => void;
		const instance = worker({
			createChangeFeed: (notify) => {
				wake = notify;
				return { start: async () => {}, close: async () => {} };
			},
		});
		await instance.start();
		let release: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const due = vi
			.spyOn(integrations, 'dueJobs')
			.mockImplementationOnce(async () => {
				await gate;
				return [];
			});
		const pass = instance.reconcile();
		try {
			await vi.waitFor(() => expect(due).toHaveBeenCalledOnce());
			for (let i = 0; i < 5; i++) {
				wake(scope);
			}
		} finally {
			release();
			await pass;
		}
		await vi.waitFor(() => expect(due).toHaveBeenCalledTimes(2));
		await instance.stop();
		wake(scope);
		expect(due).toHaveBeenCalledTimes(2);
	});

	it('updates affected embeds on commit, including both round indexes on a move', async () => {
		const instance = worker();
		await instance.reconcile();
		const { nodes } = (await database.store.read(scope)).document;
		const embeds = (channelId: string) =>
			JSON.stringify(
				discord.serverState.messages
					.get(channelId)
					?.filter((message) => message.pinned)
			);
		const puzzle = nodes[puzzleId].discord!.channelId;
		const oldIndex = nodes[roundId].discord!.indexChannelId!;
		const newIndex = nodes[rootId].discord!.indexChannelId!;
		await vi.waitFor(() => {
			for (const channelId of [puzzle, oldIndex, newIndex]) {
				expect(
					discord.serverState.messages
						.get(channelId)
						?.some((m) => m.pinned)
				).toBe(true);
			}
		});
		const rootChannel = discord.getGuild().channels.cache.get(newIndex);
		if (rootChannel?.type !== ChannelType.GuildText) {
			throw new Error('Expected round index.');
		}
		const fetchPinned = vi.spyOn(rootChannel.messages, 'fetchPinned');

		const model = await instance.models.getHuntModel(scope);
		const read = vi.spyOn(database.store, 'read');
		const readRevision = vi.spyOn(database.store, 'readRevision');
		model.dispatch({
			type: 'set-property',
			nodeId: puzzleId,
			property: 'answer',
			value: 'BINGO',
		});
		await model.flush();
		await vi.waitFor(() => {
			expect(embeds(puzzle)).toContain('BINGO');
			expect(embeds(oldIndex)).toContain('-# `BINGO`');
		});
		expect(fetchPinned).not.toHaveBeenCalled();
		expect(read).not.toHaveBeenCalled(); // Rendering used the committed command response.
		expect(readRevision).not.toHaveBeenCalled();

		await submit({ type: 'move', nodeId: puzzleId, parentId: rootId });
		await vi.waitFor(() => {
			expect(embeds(oldIndex)).not.toContain('-# `BINGO`');
			expect(embeds(newIndex)).toContain('-# `BINGO`');
		});
		await submit({ type: 'delete', nodeId: puzzleId });
		await vi.waitFor(() =>
			expect(embeds(newIndex)).not.toContain('-# `BINGO`')
		);
		expect(createSheet).toHaveBeenCalledOnce();
		expect(errors).toEqual([]);
	});

	it('scans cold idle hunts and handles hints without reading hunts, opening models, or repairing drift', async () => {
		await runOnce(); // Provision the fixture and drain its events.
		const { nodes } = (await database.store.read(scope)).document;
		const id = nodes[puzzleId].discord!.channelId;
		const channel = discord.getGuild().channels.cache.get(id);
		if (channel?.type !== ChannelType.GuildText) {
			throw new Error('Expected puzzle channel');
		}
		await channel.setName('drift');
		const getGuild = vi.fn(() => discord.getGuild());
		const jobs = vi.spyOn(integrations, 'dueJobs');
		const events = vi.spyOn(integrations, 'dueEvents');
		const read = vi.spyOn(database.store, 'read');
		const readRevision = vi.spyOn(database.store, 'readRevision');
		let wake!: (scope: HuntScope) => void;
		const instance = worker({
			getGuild,
			createChangeFeed: (notify) => {
				wake = notify;
				return { start: async () => {}, close: async () => {} };
			},
		});
		const open = vi.spyOn(instance.models, 'getHuntModel');
		// A notification can be the first observation (e.g. beyond the discovery page).
		vi.spyOn(integrations, 'discover').mockResolvedValueOnce([]);
		await instance.start();
		wake(scope);
		await instance.reconcile();
		await instance.reconcile();
		await stopWorker(instance);
		await runOnce({ getGuild }); // First observation via cold scan.
		expect(open).not.toHaveBeenCalled();
		expect(read).not.toHaveBeenCalled();
		expect(readRevision).not.toHaveBeenCalled();
		expect(jobs).toHaveBeenCalledTimes(4);
		expect(events).toHaveBeenCalledTimes(4);
		expect(getGuild).not.toHaveBeenCalled();
		expect(discord.serverState.findChannelBy('id', id).name).toBe('drift');
		expect(errors).toEqual([]);
	});

	it('opens one cold model to catch up on pending jobs, using current names and newly committed parent IDs', async () => {
		await submit({
			type: 'set-property',
			nodeId: puzzleId,
			property: 'name',
			value: 'Latest puzzle',
		});
		const instance = worker();
		// Hold SSE delivery through this pass: parent-before-child planning must not wait for it.
		let latestCompletion: HuntSnapshot;
		deliverCompletion = async (snapshot) => {
			if (
				!latestCompletion ||
				snapshot.revision > latestCompletion.revision
			) {
				latestCompletion = snapshot;
			}
		};
		const read = vi.spyOn(database.store, 'read');
		const readRevision = vi.spyOn(database.store, 'readRevision');
		await instance.start();
		await instance.reconcile(); // Drain any display work the pass may already have queued.
		expect(read).toHaveBeenCalledExactlyOnceWith({
			guildId: scope.guildId,
			huntId: scope.huntId,
		});
		expect(readRevision).not.toHaveBeenCalled();
		const pinned = () =>
			[...discord.serverState.messages.values()]
				.flat()
				.filter((m) => m.pinned);
		expect(pinned()).toHaveLength(0);
		await refreshOpenModels(latestCompletion);
		await vi.waitFor(() => expect(pinned()).toHaveLength(3));
		await stopWorker(instance);
		const snapshot = await database.store.read(scope);
		const puzzle = snapshot.document.nodes[puzzleId];
		expect(puzzle).toMatchObject({
			sheetId: 'sheet-1',
			discord: { channelId: expect.any(String) },
		});
		expect(createSheet).toHaveBeenCalledExactlyOnceWith(
			'Latest puzzle',
			'folder',
			{ timeout: 30000 }
		);
		const channel = discord.serverState.findChannelBy(
			'id',
			puzzle.discord!.channelId
		);
		expect(channel.parent_id).toBe(
			snapshot.document.nodes[roundId].discord!.channelId
		);
		expect(
			channel.permission_overwrites!.map((entry) => entry.id)
		).toContain(snapshot.document.nodes[rootId].discord!.roleId);
		expect(messages()).toEqual([
			'New puzzle unlocked in round "Round": "Puzzle".',
		]);
		expect(errors).toEqual([]);
		const counts = [
			discord.serverState.roles.length,
			discord.serverState.channels.length,
		];
		await worker().reconcile();
		expect([
			discord.serverState.roles.length,
			discord.serverState.channels.length,
		]).toEqual(counts);
		expect(createSheet).toHaveBeenCalledTimes(1);
		expect(
			(
				await database.pool.query(
					'SELECT id FROM integration_jobs WHERE completed_at IS NULL AND cancelled_at IS NULL'
				)
			).rows
		).toEqual([]);
	});

	it('honors scan bounds and never touches an unauthorized guild', async () => {
		await database.store.create('unrelated', {
			name: 'Unconfigured unrelated hunt',
		});
		const instance = worker({
			jobsPerHunt: 1,
			eventsPerHunt: 1,
		});
		await instance.reconcile();
		expect(
			(
				await database.pool.query(
					'SELECT id FROM integration_jobs WHERE completed_at IS NOT NULL'
				)
			).rows.length
		).toBeLessThanOrEqual(1);
		for (let i = 0; i < 10; i++) {
			await makeDue();
			await instance.reconcile();
		}
		expect(
			(await database.store.read(scope)).document.nodes[puzzleId]
		).toHaveProperty('sheetId');
		expect(createSheet).toHaveBeenCalledTimes(1);
	});

	it('keeps jobs pending when LISTEN beats the live model, then provisions them after refresh', async () => {
		await runOnce();
		const instance = worker();
		const model = await instance.models.getHuntModel(scope);
		const id = crypto.randomUUID();
		// Commit without delivering this single incoming model notification yet.
		const { snapshot } = await database.store.submit(scope, {
			commandId: crypto.randomUUID(),
			command: {
				type: 'add',
				nodes: [
					{
						id,
						type: 'puzzle',
						name: 'Delayed',
						url: '',
						parentId: roundId,
					},
				],
			},
		});
		const read = vi.spyOn(database.store, 'read');
		const channelCount = discord.serverState.channels.length;
		createSheet.mockClear();
		await instance.reconcile();
		expect(read).not.toHaveBeenCalled();
		expect(createSheet).not.toHaveBeenCalled();
		expect(discord.serverState.channels).toHaveLength(channelCount);
		const { rows } = await database.pool.query(
			`SELECT target, attempts, available_at > now() AS delayed FROM integration_jobs
			 WHERE node_id = $1 AND completed_at IS NULL AND cancelled_at IS NULL ORDER BY target`,
			[id]
		);
		expect(rows).toEqual([
			{ target: 'discord', attempts: 1, delayed: true },
			{ target: 'google', attempts: 1, delayed: true },
		]);

		await model.refresh(snapshot.revision);
		expect(read).toHaveBeenCalledOnce();
		await makeDue();
		await instance.reconcile();
		expect(createSheet).toHaveBeenCalledExactlyOnceWith(
			'Delayed',
			'folder',
			{ timeout: 30000 }
		);
		expect(
			(await database.store.read(scope)).document.nodes[id]
		).toMatchObject({
			discord: { channelId: expect.any(String) },
			sheetId: 'sheet-2',
		});
	});

	it('defers unconfigured seed hunts without provisioning', async () => {
		await database.pool.query(
			"UPDATE hunts SET configuration = '{}'::jsonb WHERE id = $1",
			[scope.huntId]
		);
		const before = discord.serverState.channels.length;
		await worker().reconcile();
		expect(discord.serverState.channels).toHaveLength(before);
		expect(createSheet).not.toHaveBeenCalled();
		expect(
			errors.some((error) => error.message.includes('not configured'))
		).toBe(true);
		expect(
			(
				await database.pool.query(
					"SELECT id FROM integration_jobs WHERE confirmed <> '{}'::jsonb"
				)
			).rows
		).toEqual([]);
	});

	it('limits concurrent sheet copies alongside Discord and saves out-of-order results to their puzzles', async () => {
		const instance = worker();
		await instance.reconcile();
		const batch = await queueSheetBatch(maxConcurrentSheetJobs + 1);
		const pass = instance.reconcile();
		try {
			await vi.waitFor(async () => {
				const { nodes } = (await database.store.read(scope)).document;
				for (const { id } of batch.nodes) {
					expect(nodes[id].discord).toBeDefined();
				}
				expect(batch.copies.size).toBe(maxConcurrentSheetJobs);
			});
			// A completion refresh may still be reading back the last Discord association.
			await vi.waitFor(() => expect(database.pool.idleCount).toBe(1));
			expect(messages()).toHaveLength(1); // Only the pre-batch puzzle.
			const started = [...batch.copies.values()];
			started[started.length - 1].finish();
			await vi.waitFor(() =>
				expect(batch.copies.size).toBe(batch.nodes.length)
			);
		} finally {
			batch.releaseAll();
			await pass;
		}
		const { nodes } = (await database.store.read(scope)).document;
		for (const { id, name } of batch.nodes) {
			expect(nodes[id]).toHaveProperty('sheetId', `sheet-${name}`);
		}
		expect(createSheet).toHaveBeenCalledTimes(batch.nodes.length);
		expect(messages().slice(1)).toEqual(
			batch.nodes.map(
				({ name }) => `New puzzle unlocked in round "Round": "${name}".`
			)
		);
		expect(errors).toEqual([]);
	});

	it('joins a running pass and drains every started copy on shutdown without admitting another', async () => {
		const instance = worker();
		await instance.reconcile();
		const batch = await queueSheetBatch(maxConcurrentSheetJobs + 1);
		const retryError = new Error('Retry bookkeeping unavailable');
		const copyError = new Error('Sheet unavailable');
		vi.spyOn(integrations, 'failJob').mockRejectedValueOnce(retryError);
		const pass = instance.reconcile();
		try {
			await vi.waitFor(() =>
				expect(batch.copies.size).toBe(maxConcurrentSheetJobs)
			);
			expect(instance.reconcile()).toBe(pass);
			let stopped = false;
			const stopping = instance.stop().then(() => {
				stopped = true;
			});
			const [[, failed], [name, successful]] = [...batch.copies];
			const { id } = batch.nodes.find((node) => node.name === name)!;
			failed.fail(copyError);
			successful.finish();
			await vi.waitFor(async () => {
				expect(integrations.failJob).toHaveBeenCalledOnce();
				const { nodes } = (await database.store.read(scope)).document;
				expect(nodes[id]).toHaveProperty('sheetId', `sheet-${name}`);
			});
			expect(stopped).toBe(false);
			batch.releaseAll();
			await stopping;
		} finally {
			batch.releaseAll();
			await pass;
		}
		expect(createSheet).toHaveBeenCalledTimes(maxConcurrentSheetJobs);
		expect(errors).toContain(retryError);
		expect(errors).toContainEqual(
			expect.objectContaining({ cause: copyError })
		);
	});

	it('retries lost Discord create responses and reuses independently confirmed IDs after restart', async () => {
		const guild = discord.getGuild();
		const original = guild.channels.create.bind(guild.channels);
		const rejected = new Error('Response lost after creation');
		vi.spyOn(guild.channels, 'create')
			.mockImplementationOnce(async (options) => {
				await original(options);
				throw rejected;
			})
			.mockImplementation(original);
		const first = worker();
		await first.reconcile();
		const { rows: failed } = await database.pool.query(
			`SELECT attempts, last_error, available_at > now() AS delayed FROM integration_jobs
			 WHERE node_id = $1 AND target = 'discord'`,
			[rootId]
		);
		expect(failed[0]).toMatchObject({
			attempts: 1,
			delayed: true,
			last_error: expect.stringContaining('Response lost'),
		});
		const {
			rows: [{ confirmed }],
		} = await database.pool.query<{ confirmed: Record<string, string> }>(
			"SELECT confirmed FROM integration_jobs WHERE node_id = $1 AND target = 'discord'",
			[rootId]
		);
		expect(confirmed).toHaveProperty('role');
		expect(confirmed).toHaveProperty('indexChannel');
		const roles = discord.serverState.roles.length;
		await first.reconcile();
		expect(discord.serverState.roles).toHaveLength(roles);
		await stopWorker(first);
		await makeDue();
		await worker().reconcile();
		const root = (await database.store.read(scope)).document.nodes[rootId];
		expect(root.discord!.roleId).toBe(confirmed.role);
		expect(root.discord!.indexChannelId).toBe(confirmed.indexChannel);
		expect(
			discord.serverState.roles.filter((role) => role.name === 'Root')
		).toHaveLength(1);
		const categories = discord.serverState.channels.filter(
			(channel) =>
				channel.type === ChannelType.GuildCategory &&
				channel.name === 'root'
		);
		expect(categories).toHaveLength(2);
		expect(
			categories.filter(
				(channel) => channel.id === root.discord!.channelId
			)
		).toHaveLength(1);
	});

	it('retries an unknown sheet creation outcome after restart, without letting later jobs bypass backoff', async () => {
		const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const onError = vi.fn();
		const copyError = new Error('Response lost after copying');
		const copied: string[] = [];
		createSheet.mockImplementation(async () => {
			const id = `sheet-${copied.length + 1}`;
			copied.push(id);
			if (copied.length === 1) {
				throw copyError;
			}
			return id;
		});
		await runOnce({ onError });
		expect(
			warnings.mock.calls.map(([line]) => JSON.parse(line))
		).toContainEqual(
			expect.objectContaining({
				event: 'worker.retry_scheduled',
				work: 'google-sheet',
				attempt: 1,
				delayMs: 10000,
			})
		);
		expect(onError).toHaveBeenCalledWith(
			expect.objectContaining({ cause: copyError }),
			{ guildId: scope.guildId, huntId: scope.huntId }
		);
		expect(warnings).toHaveBeenCalledBefore(onError);
		await submit({
			type: 'set-property',
			nodeId: puzzleId,
			property: 'name',
			value: 'Changed later',
		});
		await runOnce();
		expect(copied).toEqual(['sheet-1']);
		await makeDue();
		await worker().reconcile();
		expect(copied).toEqual(['sheet-1', 'sheet-2']);
		expect(
			(await database.store.read(scope)).document.nodes[puzzleId]
		).toHaveProperty('sheetId', 'sheet-2');
		expect(createSheet).toHaveBeenLastCalledWith(
			'Changed later',
			'folder',
			{ timeout: 30000 }
		);
	});

	it('retries a successful creation whose result could not be checkpointed', async () => {
		const checkpoint =
			integrations.markResourceProvisioned.bind(integrations);
		vi.spyOn(integrations, 'markResourceProvisioned').mockImplementation(
			async (...args) => {
				if (args[2] === 'sheet') {
					throw new Error('Checkpoint connection failed');
				}
				return checkpoint(...args);
			}
		);
		await runOnce();
		vi.restoreAllMocks();
		await makeDue();
		await worker().reconcile();
		expect(createSheet).toHaveBeenCalledTimes(2);
		expect(
			(await database.store.read(scope)).document.nodes[puzzleId]
		).toHaveProperty('sheetId', 'sheet-2');
		expect(
			errors.some((error) =>
				error.message.includes('Checkpoint connection failed')
			)
		).toBe(true);
	});

	it('leaves failed pins for manual repair instead of retrying unchanged nodes', async () => {
		const put = vi
			.mocked(discord.getClient().rest.put)
			.getMockImplementation()!;
		vi.spyOn(discord.getClient().rest, 'put')
			.mockRejectedValueOnce(new Error('Pin unavailable'))
			.mockImplementation(put);
		const instance = worker();
		await instance.reconcile();
		// The committed notification queues a best-effort render after the job pass.
		await vi.waitFor(() => {
			const cards = [...discord.serverState.messages.values()]
				.flat()
				.filter((m) => m.components?.length);
			expect(cards.filter((m) => m.pinned)).toHaveLength(2);
			expect(
				errors.some((e) => e.message.includes('Pin unavailable'))
			).toBe(true);
		});
		const messageCount = [...discord.serverState.messages.values()].flat()
			.length;
		await instance.reconcile();
		expect([...discord.serverState.messages.values()].flat()).toHaveLength(
			messageCount
		);
		const unpinned = [...discord.serverState.messages.values()]
			.flat()
			.find((message) => message.components?.length && !message.pinned)!;
		await instance.resync(scope, discord.getGuild(), unpinned.channel_id);
		expect([...discord.serverState.messages.values()].flat()).toHaveLength(
			messageCount + 1
		);
		expect(errors.map((error) => error.message)).toEqual([
			expect.stringContaining('Pin unavailable'),
		]);
		const cards = [...discord.serverState.messages.values()]
			.flat()
			.filter((message) => message.components?.length);
		expect(cards.filter((message) => message.pinned)).toHaveLength(3);
		expect(cards.filter((message) => !message.pinned)).toHaveLength(1);
		await instance.reconcile();
		expect([...discord.serverState.messages.values()].flat()).toHaveLength(
			messageCount + 1
		);
	});

	it('reuses a confirmed sheet after completion fails before committing', async () => {
		const complete = integrations.completeJob.bind(integrations);
		let reject = true;
		vi.spyOn(integrations, 'completeJob').mockImplementation(
			async (scope, workId, result) => {
				if (reject && result?.property === 'sheetId') {
					reject = false;
					throw new Error('Completion unavailable');
				}
				return complete(scope, workId, result);
			}
		);
		await runOnce();
		expect(
			(await database.store.read(scope)).document.nodes[puzzleId]
		).not.toHaveProperty('sheetId');
		await makeDue();
		await worker().reconcile();
		expect(createSheet).toHaveBeenCalledTimes(1);
		expect(
			(await database.store.read(scope)).document.nodes[puzzleId]
		).toHaveProperty('sheetId', 'sheet-1');
	});

	it('periodically discovers commands committed after startup without notification hints', async () => {
		await runOnce(); // Keep the periodic worker cold until the new job is visible.
		const instance = worker({ intervalMs: 20 });
		await instance.start();
		const laterId = crypto.randomUUID();
		await submit({
			type: 'add',
			nodes: [
				{
					id: laterId,
					type: 'puzzle',
					name: 'Later',
					url: '',
					parentId: roundId,
				},
			],
		});
		await vi.waitFor(async () => {
			expect(
				(await database.store.read(scope)).document.nodes[laterId]
			).toHaveProperty('sheetId');
		});
		await instance.stop();
		expect(createSheet).toHaveBeenCalledTimes(2);
	});

	it('preserves confirmed results when a manual association races sheet creation', async () => {
		createSheet.mockImplementationOnce(async () => {
			await submit({
				type: 'set-property',
				nodeId: puzzleId,
				property: 'sheetId',
				value: 'manual-sheet',
			});
			return 'created-sheet';
		});
		await worker().reconcile();
		expect(
			(await database.store.read(scope)).document.nodes[puzzleId]
		).toHaveProperty('sheetId', 'manual-sheet');
		const { rows } = await database.pool.query(
			"SELECT id, confirmed, last_error FROM integration_jobs WHERE node_id = $1 AND target = 'google' ORDER BY source_revision",
			[puzzleId]
		);
		expect(rows[0]).toMatchObject({
			confirmed: { sheet: 'created-sheet' },
			last_error: expect.stringContaining('association changed'),
		});
		await makeDue();
		await worker().reconcile();
		expect(createSheet).toHaveBeenCalledTimes(1);
		expect(
			(
				await database.pool.query(
					'SELECT completed_at IS NOT NULL AS completed FROM integration_jobs WHERE id = $1',
					[rows[0].id]
				)
			).rows
		).toEqual([{ completed: true }]);
	});

	it('cannot attach cancelled results to a replacement node and retains their diagnostics', async () => {
		createSheet.mockImplementationOnce(async () => {
			await submit({ type: 'delete', nodeId: puzzleId });
			await submit({
				type: 'add',
				nodes: [
					{
						id: puzzleId,
						type: 'puzzle',
						parentId: roundId,
						name: 'Replacement',
						url: '',
					},
				],
			});
			return 'orphan-sheet';
		});
		await runOnce();
		await worker().reconcile();
		expect(
			(await database.store.read(scope)).document.nodes[puzzleId]
		).toHaveProperty('sheetId', 'sheet-1');
		const { rows } = await database.pool.query(
			"SELECT confirmed, cancelled_at IS NOT NULL AS cancelled, last_error FROM integration_jobs WHERE node_id = $1 AND target = 'google' ORDER BY source_revision",
			[puzzleId]
		);
		expect(rows[0]).toMatchObject({
			confirmed: { sheet: 'orphan-sheet' },
			cancelled: true,
			last_error: expect.stringContaining('no longer pending'),
		});
		expect(rows[1]).toMatchObject({
			confirmed: { sheet: 'sheet-1' },
			cancelled: false,
		});
		expect(createSheet).toHaveBeenCalledTimes(2);
	});

	it('delivers a puzzle-add log even when the queued event has no parent name', async () => {
		await database.pool.query(
			`UPDATE integration_events SET payload = payload - 'parentName'
			 WHERE hunt_id = $1 AND payload->'event'->>'type' = 'node-added'`,
			[scope.huntId]
		);
		await worker().reconcile();
		expect(messages()).toContain(
			'New puzzle unlocked in round "unknown round": "Puzzle".'
		);
	});

	it('delivers distinct historical logs in order, and deletes tombstone IDs without deleting sheets', async () => {
		await runOnce();
		const puzzle = (await database.store.read(scope)).document.nodes[
			puzzleId
		];
		await submit({
			type: 'set-property',
			nodeId: puzzleId,
			property: 'status',
			value: 'First status',
		});
		await submit({
			type: 'set-property',
			nodeId: puzzleId,
			property: 'status',
			value: 'Second status',
		});
		await submit({
			type: 'set-property',
			nodeId: puzzleId,
			property: 'answer',
			value: 'ANSWER',
		});
		await submit({ type: 'delete', nodeId: puzzleId });
		const instance = worker();
		const open = vi.spyOn(instance.models, 'getHuntModel');
		const read = vi.spyOn(database.store, 'read');
		const readRevision = vi.spyOn(database.store, 'readRevision');
		await instance.reconcile();
		expect(open).not.toHaveBeenCalled();
		expect(read).not.toHaveBeenCalled();
		expect(readRevision).not.toHaveBeenCalled();
		expect(messages()).toEqual([
			'New puzzle unlocked in round "Round": "Puzzle".',
			'Status updated for Puzzle: "First status".',
			'Status updated for Puzzle: "Second status".',
			'Puzzle solved! Answer: "ANSWER".',
		]);
		expect(
			discord.serverState.channels.some(
				(value) => value.id === puzzle.discord!.channelId
			)
		).toBe(false);
		expect(
			discord.serverState.roles.some(
				(value) => value.id === puzzle.discord!.roleId
			)
		).toBe(false);
		expect(createSheet).toHaveBeenCalledTimes(1);
		await worker().reconcile();
		expect(messages()).toHaveLength(4);
		expect(
			(
				await database.pool.query(
					'SELECT * FROM integration_events WHERE delivered_at IS NULL'
				)
			).rows
		).toEqual([]);
	});

	it.each(['send response', 'acknowledgement'] as const)(
		'retries a log after a lost %s, accepting duplicate delivery',
		async (failure) => {
			const snapshot = await database.store.read(scope);
			const channel = discord
				.getGuild()
				.channels.cache.get(
					snapshot.document.configuration.loggingChannelIds!.puzzleAdd
				)!;
			if (!channel.isTextBased()) {
				throw new Error('Expected logging channel');
			}
			if (failure === 'send response') {
				const send = channel.send.bind(channel);
				vi.spyOn(channel, 'send').mockImplementationOnce(
					async (content) => {
						await send(content);
						throw new Error('Response lost after delivery');
					}
				);
			} else {
				const complete = integrations.completeEvent.bind(integrations);
				let fail = true;
				vi.spyOn(integrations, 'completeEvent').mockImplementation(
					async (scope, event, messageId) => {
						if (fail && messageId !== undefined) {
							fail = false;
							throw new Error('Response lost after delivery');
						}
						return complete(scope, event, messageId);
					}
				);
			}

			await worker().reconcile();
			expect(messages()).toHaveLength(1);
			await worker().reconcile();
			expect(messages()).toHaveLength(1);
			await makeDue();
			await worker().reconcile();
			expect(messages()).toEqual([
				'New puzzle unlocked in round "Round": "Puzzle".',
				'New puzzle unlocked in round "Round": "Puzzle".',
			]);
			const { rows } = await database.pool.query(
				`SELECT last_error, attempts, delivered_at IS NOT NULL AS delivered FROM integration_events WHERE attempts > 1`
			);
			expect(rows).toHaveLength(1);
			expect(rows[0]).toMatchObject({
				last_error: expect.stringContaining(
					'Response lost after delivery'
				),
				attempts: 2,
				delivered: true,
			});
		}
	);

	it('counts and backs off event attempts even when the logging channel is unavailable before sending', async () => {
		const snapshot = await database.store.read(scope);
		const guild = discord.getGuild();
		const channelId =
			snapshot.document.configuration.loggingChannelIds!.puzzleAdd;
		const channel = guild.channels.cache.get(channelId)!;
		guild.channels.cache.delete(channelId);
		const instance = worker();
		await instance.reconcile();
		const readRevision = vi.spyOn(database.store, 'readRevision');
		await makeDue();
		await instance.reconcile();
		expect(readRevision).not.toHaveBeenCalled(); // The event is due without a new revision.
		const { rows } = await database.pool.query(
			`SELECT attempts, last_error, available_at > now() + interval '15 seconds' AS backed_off
			 FROM integration_events WHERE delivered_at IS NULL`
		);
		expect(rows).toEqual([
			{
				attempts: 2,
				last_error: expect.stringContaining('unavailable'),
				backed_off: true,
			},
		]);
		guild.channels.cache.set(channelId, channel);
		await makeDue();
		await instance.reconcile();
		expect(messages()).toEqual([
			'New puzzle unlocked in round "Round": "Puzzle".',
		]);
	});

	it('reports the failed send and database failure without claiming a retry', async () => {
		const { configuration } = (await database.store.read(scope)).document;
		const channel = discord
			.getGuild()
			.channels.cache.get(configuration.loggingChannelIds!.puzzleAdd);
		if (!channel?.isTextBased()) {
			throw new Error('Expected logging channel');
		}
		vi.spyOn(channel, 'send').mockRejectedValueOnce(
			new TypeError('Send failed')
		);
		vi.spyOn(integrations, 'failEvent').mockRejectedValueOnce(
			Object.assign(new Error('Database unavailable'), {
				code: 'ECONNRESET',
			})
		);
		const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const failures = vi
			.spyOn(console, 'error')
			.mockImplementation(() => {});
		await runOnce({ onError: undefined });
		const records = failures.mock.calls.map(([line]) => JSON.parse(line));
		expect(records).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					event: 'worker.outcome_record_failed',
					work: 'discord-log',
					error: expect.objectContaining({
						cause: expect.objectContaining({
							type: 'TypeError',
						}),
					}),
				}),
				expect.objectContaining({
					event: 'worker.pass_failed',
					error: expect.objectContaining({
						code: 'ECONNRESET',
					}),
				}),
			])
		);
		expect(warnings.mock.calls.flat().join('')).not.toContain(
			'worker.retry_scheduled'
		);
	});

	it('releases later queued logs after three failed sends, even across a worker restart', async () => {
		const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const failures = vi
			.spyOn(console, 'error')
			.mockImplementation(() => {});
		await runOnce();
		for (const value of ['First', 'Second']) {
			await submit({
				type: 'set-property',
				nodeId: puzzleId,
				property: 'status',
				value,
			});
		}
		const { configuration } = (await database.store.read(scope)).document;
		const channel = discord
			.getGuild()
			.channels.cache.get(
				configuration.loggingChannelIds!.puzzleStatusUpdate
			)!;
		if (!channel.isTextBased()) {
			throw new Error('Expected logging channel');
		}
		const send = vi.spyOn(channel, 'send');
		for (let attempt = 1; attempt <= 3; attempt++) {
			send.mockRejectedValueOnce(new Error(`Failed send ${attempt}`));
			await makeDue();
			await worker({ eventsPerHunt: 1 }).reconcile();
			expect(send).toHaveBeenNthCalledWith(
				attempt,
				'Status updated for Puzzle: "First".'
			);
			if (attempt < 3) {
				expect(await integrations.dueEvents(scope)).toEqual([]);
			}
		}
		const { rows } = await database.pool.query(
			`SELECT attempts, last_error, payload, delivered_at, message_id
			 FROM integration_events WHERE skipped_at IS NOT NULL`
		);
		expect(rows).toMatchObject([
			{
				attempts: 3,
				last_error: expect.stringContaining('Failed send 3'),
				payload: { event: { node: { status: 'First' } } },
				delivered_at: null,
				message_id: null,
			},
		]);
		expect(
			warnings.mock.calls.map(([line]) => JSON.parse(line))
		).toMatchObject([
			{
				event: 'worker.retry_scheduled',
				work: 'discord-log',
				attempt: 1,
				delayMs: 10000,
			},
			{
				event: 'worker.retry_scheduled',
				work: 'discord-log',
				attempt: 2,
				delayMs: 20000,
			},
		]);
		expect(
			failures.mock.calls.map(([line]) => JSON.parse(line))
		).toMatchObject([
			{ event: 'worker.event_skipped', level: 'error', attempt: 3 },
		]);
		const output = JSON.stringify([
			...warnings.mock.calls,
			...failures.mock.calls,
		]);
		for (const secret of ['Failed send', 'First', scope.huntId, puzzleId]) {
			expect(output).not.toContain(secret);
		}
		await makeDue();
		await worker().reconcile();
		expect(send).toHaveBeenCalledTimes(4);
		expect(send).toHaveBeenLastCalledWith(
			'Status updated for Puzzle: "Second".'
		);
		expect(await integrations.dueEvents(scope)).toEqual([]);
	});

	it('retries partially completed tombstone deletion idempotently beyond three failures', async () => {
		await runOnce();
		const puzzle = (await database.store.read(scope)).document.nodes[
			puzzleId
		];
		await submit({ type: 'delete', nodeId: puzzleId });
		const guild = discord.getGuild();
		const remove = vi.spyOn(guild.channels, 'delete');
		for (let attempt = 1; attempt <= 3; attempt++) {
			remove.mockRejectedValueOnce(
				new Error('Channel deletion unavailable')
			);
			await makeDue();
			await worker().reconcile();
		}
		expect(remove).toHaveBeenCalledTimes(3);
		expect(
			discord.serverState.roles.some(
				(value) => value.id === puzzle.discord!.roleId
			)
		).toBe(false);
		expect(
			discord.serverState.channels.some(
				(value) => value.id === puzzle.discord!.channelId
			)
		).toBe(true);
		await makeDue();
		await worker().reconcile();
		expect(
			discord.serverState.channels.some(
				(value) => value.id === puzzle.discord!.channelId
			)
		).toBe(false);
		expect(
			(
				await database.pool.query(
					'SELECT * FROM integration_events WHERE delivered_at IS NULL'
				)
			).rows
		).toEqual([]);
	});

	it.each([false, true])(
		'summarizes confirmed writes once for a rendered revision (rename fails: %s)',
		async (failRename) => {
			const info = vi.spyOn(console, 'info').mockImplementation(() => {});
			const summaries = () =>
				info.mock.calls
					.map(([line]) => JSON.parse(line))
					.filter(({ event }) => event === 'discord.sync_summary');
			const instance = worker();
			const initial = await database.store.read(scope);
			await instance.reconcile(); // Provision all three nodes; their revisions queue one render.
			await instance.reconcile(); // Drain the queued render.
			const before = await database.store.read(scope);
			expect(summaries()).toMatchObject([
				{
					level: 'info',
					huntId: scope.huntId,
					fromRevision: initial.revision,
					revision: before.revision,
					cardsPosted: 3,
					cardsPinned: 3,
				},
			]);
			info.mockClear();

			if (failRename) {
				const channel = discord
					.getGuild()
					.channels.cache.get(
						before.document.nodes[puzzleId].discord!.channelId
					);
				if (channel?.type !== ChannelType.GuildText) {
					throw new Error('Expected puzzle text channel');
				}
				vi.spyOn(channel, 'setName').mockRejectedValueOnce(
					new Error('Rename failed')
				);
			}
			await submit({
				type: 'set-property',
				nodeId: puzzleId,
				property: 'name',
				value: 'New name',
			});
			await instance.reconcile();
			const after = await database.store.read(scope);
			expect(summaries()).toMatchObject([
				{
					level: 'info',
					huntId: scope.huntId,
					fromRevision: before.revision,
					revision: after.revision,
					cardsEdited: 2,
					cardsPosted: 0,
					cardsPinned: 0,
					channelsRenamed: failRename ? 0 : 1,
					channelsMoved: 0,
					permissionSetsUpdated: 0,
				},
			]);
			expect(errors).toHaveLength(failRename ? 1 : 0);
			info.mockClear();

			// The round's URL is not displayed on its Discord card.
			await submit({
				type: 'set-property',
				nodeId: roundId,
				property: 'url',
				value: 'https://hunt.example/round',
			});
			await instance.reconcile();
			expect(summaries()).toEqual([]);
		}
	);

	it('renders warm moves and renames without a poll, updating both parent embeds and descendant permissions', async () => {
		const instance = worker();
		await instance.reconcile();
		const secondId = crypto.randomUUID();
		await submit({
			type: 'add',
			nodes: [{ id: secondId, type: 'round', name: 'Second', url: '' }],
		});
		await instance.reconcile();
		await submit({ type: 'move', nodeId: roundId, parentId: secondId });
		await submit({
			type: 'set-property',
			nodeId: puzzleId,
			property: 'name',
			value: 'Renamed',
		});
		const snapshot = await database.store.read(scope);
		const puzzle = snapshot.document.nodes[puzzleId];
		const channel = () =>
			discord.serverState.findChannelBy('id', puzzle.discord!.channelId);
		const embeds = (id: string) =>
			JSON.stringify(
				discord.serverState.messages.get(
					snapshot.document.nodes[id].discord!.indexChannelId!
				)
			);
		await vi.waitFor(() => {
			expect(channel().name).toBe('renamed');
			const allowed = channel()
				.permission_overwrites!.filter(
					(entry) =>
						BigInt(entry.allow) &
						PermissionsBitField.Flags.ViewChannel
				)
				.map((entry) => entry.id);
			expect(allowed).toContain(
				snapshot.document.nodes[secondId].discord!.roleId
			);
			expect(allowed).not.toContain(
				snapshot.document.nodes[rootId].discord!.roleId
			);
			expect(embeds(roundId)).toContain(
				`<#${
					snapshot.document.nodes[secondId].discord!.indexChannelId
				}>`
			);
		});
		await submit({ type: 'move', nodeId: puzzleId, parentId: secondId });
		await vi.waitFor(() => {
			expect(channel().parent_id).toBe(
				snapshot.document.nodes[secondId].discord!.channelId
			);
			expect(embeds(secondId)).toContain('Renamed');
			expect(embeds(roundId)).not.toContain('Renamed');
		});
		expect(createSheet).toHaveBeenCalledTimes(1);
		expect(errors).toEqual([]);
	});
});
