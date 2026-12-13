import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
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
import { type Client, type TextChannel } from 'discord.js';
import { Client as PgClient } from 'pg';
import { createPuzzlehuntApp } from '@belle-puzzles/puzzlehunt-service/app';
import {
	createRequestLimits,
	type RequestLimits,
} from '@belle-puzzles/puzzlehunt-service/request-limits';
import { HttpHuntDocumentClient } from '@belle-puzzles/puzzlehunt-model/http';
import { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import {
	snowflake,
	type HuntCommand,
	type HuntScope,
} from '@belle-puzzles/puzzlehunt-model/document';
import {
	PostgresHuntChangeFeed,
	PostgresHuntIntegrationStore,
} from '@belle-puzzles/puzzlehunt-model/postgres';
import { startLocalPostgres } from '@belle-puzzles/puzzlehunt-model/testing/postgres';
import { createClient, type BelleBotClient } from '../client.js';
import { resync } from '../commands/resync.js';
import { createPuzzlehuntProvider } from '../puzzlehunt-provider.js';
import {
	getHuntContext,
	resolveHuntDescriptor,
} from '../puzzlehunt-context.js';
import { createDurableIntegrationWorker } from '../sync/durableWorker.js';
import { createBelleBotApi } from '../api.js';
import type { PostgresHuntBackend } from '../postgres-hunt.js';
import { MockDiscord } from './mockDiscord.js';
import { runCommand } from './testUtils.js';

vi.mock('../integrations/google.js');
// MockDiscord and its message authors both capture CLIENT_ID on import.
vi.hoisted(() => vi.stubEnv('CLIENT_ID', '12345'));

let database: Awaited<ReturnType<typeof startLocalPostgres>>;
let discord: MockDiscord;
let backend: PostgresHuntBackend;
let provider: ReturnType<typeof createPuzzlehuntProvider>;
let client: BelleBotClient;
let service: Server;
let baseUrl: string;
let metadata: Server | undefined;
let errors: Error[];
let requests: string[];
let token: string;
let loseNextCommand: boolean;
let loseNextCreate: boolean;
let changes: PostgresHuntChangeFeed;
const createCommand =
	'/create name: Local hunt folder_link: https://drive.google.com/drive/folders/local-folder?usp=sharing';

async function listen(server: Server): Promise<string> {
	await new Promise<void>((resolve) =>
		server.listen(0, '127.0.0.1', resolve)
	);
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
async function close(server: Server | undefined): Promise<void> {
	if (server) {
		await new Promise<void>((resolve, reject) =>
			server.close((error) => (error ? reject(error) : resolve()))
		);
	}
}
beforeAll(async () => {
	database = await startLocalPostgres();
	changes = new PostgresHuntChangeFeed(
		() => new PgClient(database.pool.options),
		undefined,
		undefined,
		(guildId) => client?.puzzlehuntProvider.invalidateActive(guildId)
	);
	await changes.start();
}, 60000);
afterAll(async () => {
	vi.unstubAllEnvs();
	try {
		await changes?.close();
	} finally {
		await database?.close();
	}
}, 30000);
beforeEach(async () => {
	await database.reset();
	discord = new MockDiscord();
	errors = [];
	requests = [];
	token = 'first-server-token';
	loseNextCommand = false;
	loseNextCreate = false;
	service = createServer(
		createPuzzlehuntApp({
			store: database.store,
			changes,
			authorize: async (authorization, guildId) => {
				expect([`Service ${token}`, 'Bearer browser-token']).toContain(
					authorization
				);
				expect(guildId).toBe(discord.getGuild().id);
				return authorization === `Service ${token}`
					? { kind: 'service' }
					: { kind: 'user', userId: '1' };
			},
		})
	);
	baseUrl = await listen(service);
	const documents = new HttpHuntDocumentClient({
		baseUrl,
		authScheme: 'Service',
		getToken: () => token,
		fetch: async (input, init) => {
			requests.push(String(input));
			const response = await fetch(input, init);
			if (
				loseNextCreate &&
				init?.method === 'POST' &&
				String(input).endsWith('/hunts')
			) {
				loseNextCreate = false;
				await response.body?.cancel();
				throw new Error('Simulated lost create response');
			}
			if (loseNextCommand && String(input).includes('/commands')) {
				loseNextCommand = false;
				await response.body?.cancel();
				throw new Error('Simulated lost committed response');
			}
			return response;
		},
	});
	client = makeClient(documents);
	client.emit('clientReady', client as Client<true>);
	await client.postgresStartup;
});
afterEach(async () => {
	await client.shutdown();
	await close(metadata);
	metadata = undefined;
	await close(service);
	expect(errors).toEqual([]);
	vi.restoreAllMocks();
});

function makeWorker() {
	return createDurableIntegrationWorker({
		models: provider,
		// After startup, each test explicitly requests the passes it needs.
		intervalMs: 2147483647,
		documents: database.store,
		integrations: new PostgresHuntIntegrationStore(database.pool),
		authorizedGuildIds: () => [discord.getGuild().id],
		getGuild: () => discord.getGuild(),
		onError: (error) => errors.push(error),
	});
}
function makeClient(documents = backend.documents) {
	provider = createPuzzlehuntProvider(documents);
	backend = { documents, worker: makeWorker(), close: vi.fn(async () => {}) };
	return createClient({
		token: 'mock',
		baseClient: discord.getClient(),
		puzzlehuntProvider: provider,
		postgresHunt: backend,
		onError: async (error) => {
			errors.push(error);
		},
	});
}
async function active() {
	return database.store.readActive(discord.getGuild().id);
}
async function submit(scope: HuntScope, command: HuntCommand) {
	return database.store.submit(scope, {
		commandId: crypto.randomUUID(),
		command,
	});
}
async function model() {
	const context = await getHuntContext(client, discord.getGuild());
	if (!context) {
		throw new Error('Expected PostgreSQL context.');
	}
	return context.puzzlehunt;
}
async function rejectCommand(command: string) {
	await expect(runCommand(command, client, discord)).rejects.toThrow();
	expect(errors.length).toBeGreaterThan(0);
	return errors.splice(0);
}
function channelData(id: string) {
	return discord.serverState.findChannelBy('id', id);
}
/** Finish automatic renders from setup before observing explicit /resync repairs. */
async function settleSetupRenders() {
	const model = await provider.getActivePuzzlehunt(discord.getGuild().id);
	await model.refresh(
		await database.store.readRevision(model.committedSnapshot)
	);
	await backend.worker.reconcile();
}
async function createPuzzle() {
	await runCommand(createCommand, client, discord);
	await runCommand(
		'/add_round name: Round url: https://example.test/round',
		client,
		discord
	);
	await backend.worker.reconcile();
	const hunt = await model();
	await expect.poll(() => Array.from(hunt.rounds)[0]?.discord).toBeDefined();
	const [round] = hunt.rounds;
	await runCommand(
		'/add_puzzle name: Puzzle url: https://example.test/puzzle',
		client,
		discord,
		channelData(round.discord.indexChannelId)
	);
	await backend.worker.reconcile();
	await expect.poll(() => Array.from(hunt.puzzles)[0]?.discord).toBeDefined();
	return {
		hunt,
		round: Array.from(hunt.rounds)[0],
		puzzle: Array.from(hunt.puzzles)[0],
	};
}
async function metadataUrl(
	authorize: NonNullable<
		Parameters<typeof createBelleBotApi>[1]
	> = async () => '1',
	limits?: RequestLimits
) {
	metadata = createServer(
		createBelleBotApi(client, authorize, undefined, limits)
	);
	return `${await listen(metadata)}/guilds/${
		discord.getGuild().id
	}/puzzlehunt`;
}

async function expectQuota(response: Response) {
	expect(response.status).toBe(429);
	expect(await response.json()).toEqual({
		body: 'Too many requests. Try again later.',
	});
	expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
}

describe('HTTP-backed PostgreSQL bot', () => {
	it('creates and selects a new hunt without modifying earlier hunts', async () => {
		const guildId = discord.getGuild().id;
		const previous = await database.store.create(guildId, {
			name: 'Previous hunt',
		});
		const incomplete = await database.store.create(guildId, {
			name: 'Unfinished hunt',
			configuration: { googleFolderId: 'old-folder' },
		});
		const interaction = await runCommand(createCommand, client, discord);
		expect(interaction.editReply).toHaveBeenNthCalledWith(
			1,
			'Creating puzzle hunt...'
		);
		expect(interaction.editReply).toHaveBeenLastCalledWith(
			'Puzzle hunt created!'
		);
		const snapshot = await active();
		expect(snapshot.document.name).toBe('Local hunt');
		expect(snapshot.document.configuration).toEqual({
			googleFolderId: 'local-folder',
			indexId: expect.any(String),
			allPuzzlesRoleId: expect.any(String),
			loggingChannelIds: {
				puzzleAdd: expect.any(String),
				puzzleSolve: expect.any(String),
				puzzleStatusUpdate: expect.any(String),
			},
		});
		expect(
			(await database.store.list(discord.getGuild().id)).hunts
		).toHaveLength(3);
		expect(await database.store.read(previous)).toEqual(previous);
		expect(await database.store.read(incomplete)).toEqual(incomplete);
		const admin = discord.serverState.channels.find(
			(channel) => channel.name === 'belle-bot-admin'
		);
		expect(admin).toBeDefined();
		expect(discord.serverState.messages.get(admin.id) ?? []).toEqual([]);
		expect((await model()).guildId).toBe(guildId);
		expect(discord.serverState.channels).toHaveLength(5);
	});

	it('/hunts create reuses only the admin channel and selects the newly configured hunt', async () => {
		await runCommand(createCommand, client, discord);
		const previous = await active();
		const incomplete = await database.store.create(previous.guildId, {
			name: 'Incomplete setup',
		});
		const state = discord.serverState;
		const admin = state.findChannelBy('name', 'belle-bot-admin');
		const previousChannels = new Set(state.channels.map(({ id }) => id));
		const previousRoles = new Set(state.roles.map(({ id }) => id));
		const interaction = await runCommand(
			'/hunts create name: Second hunt folder_link: https://drive.google.com/drive/folders/second-folder?usp=share_link',
			client,
			discord,
			admin
		);
		expect(interaction.editReply).toHaveBeenLastCalledWith(
			'Puzzle hunt created!'
		);
		const next = await active();
		expect(next.huntId).not.toBe(previous.huntId);
		expect(next.huntId).not.toBe(incomplete.huntId);
		expect(await database.store.read(previous)).toEqual(previous);
		expect(await database.store.read(incomplete)).toEqual(incomplete);
		expect(next.document.name).toBe('Second hunt');
		expect(
			state.channels.filter(({ name }) => name === 'belle-bot-admin')
		).toEqual([admin]);
		const channels = state.channels.filter(
			({ id }) => !previousChannels.has(id)
		);
		const roles = state.roles.filter(({ id }) => !previousRoles.has(id));
		expect(roles.map(({ name }) => name)).toEqual(['All Puzzles']);
		expect(channels).toHaveLength(4);
		const channel = (name: string) =>
			channels.find((item) => item.name === name);
		const logs = channel('logs').id;
		const adds = channel('puzzle-add-solves');
		const updates = channel('puzzle-updates');
		expect([adds.parent_id, updates.parent_id]).toEqual([logs, logs]);
		expect(next.document.configuration).toEqual({
			googleFolderId: 'second-folder',
			indexId: channel('puzzle-index').id,
			allPuzzlesRoleId: roles[0].id,
			loggingChannelIds: {
				puzzleAdd: adds.id,
				puzzleSolve: adds.id,
				puzzleStatusUpdate: updates.id,
			},
		});
	});

	it('serializes simultaneous PostgreSQL creates instead of provisioning twice', async () => {
		const interactions = vi.spyOn(discord, 'createCommandInteraction');
		const results = await Promise.allSettled([
			runCommand(createCommand, client, discord),
			runCommand(createCommand, client, discord),
		]);
		expect(results.some((result) => result.status === 'rejected')).toBe(
			true
		);
		expect(errors.splice(0)).toEqual([
			expect.objectContaining({ status: 409 }),
		]);
		expect(
			(await database.store.list(discord.getGuild().id)).hunts
		).toHaveLength(1);
		expect(
			discord.serverState.channels.filter(
				(channel) => channel.name === 'belle-bot-admin'
			)
		).toHaveLength(1);
		for (const result of interactions.mock.results) {
			expect(result.value.deferReply).toHaveBeenCalledOnce();
		}
	});

	it('rejects an empty folder ID before creating a document or external resources', async () => {
		await runCommand(
			'/create name: Invalid folder_link: https://drive.google.com/drive/folders/?usp=sharing',
			client,
			discord
		);
		expect(
			(await database.store.list(discord.getGuild().id)).hunts
		).toEqual([]);
		expect(discord.serverState.channels).toEqual([]);
	});

	it('leaves the hunt after a Discord failure and respects the admin channel on rerun', async () => {
		vi.spyOn(discord.getGuild().roles, 'create').mockRejectedValueOnce(
			new Error('Uncertain role creation')
		);
		expect((await rejectCommand(createCommand))[0].message).toContain(
			'Uncertain role creation'
		);
		const snapshot = await active();
		expect(snapshot.document.configuration).toEqual({});
		await rejectCommand(createCommand);
		expect(
			(await database.store.list(snapshot.guildId)).hunts
		).toHaveLength(1);
		await expect(
			resolveHuntDescriptor(client, discord.getGuild())
		).rejects.toMatchObject({ status: 409 });
	});

	it('can create again after a lost response if no admin channel was created', async () => {
		loseNextCreate = true;
		await rejectCommand(createCommand);
		expect(discord.serverState.channels).toEqual([]);
		const incomplete = await active();
		expect((await rejectCommand('/reset_server'))[0]).toMatchObject({
			status: 409,
		});
		await runCommand(createCommand, client, discord);
		expect((await active()).huntId).not.toBe(incomplete.huntId);
		expect(await database.store.read(incomplete)).toEqual(incomplete);
		expect(
			(await database.store.list(discord.getGuild().id)).hunts
		).toHaveLength(2);
	});

	it('does not resubmit after a lost configuration acknowledgement', async () => {
		const submit = vi.spyOn(backend.documents, 'submit');
		loseNextCommand = true;
		await rejectCommand(createCommand);
		await rejectCommand(createCommand);
		expect(submit).toHaveBeenCalledOnce();
	});

	it('does not report success before configuration acknowledgement', async () => {
		const submitCommand = database.store.submit.bind(database.store);
		let release: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const committed = vi.fn();
		vi.spyOn(database.store, 'submit').mockImplementationOnce(
			async (scope, request) => {
				const result = await submitCommand(scope, request);
				committed();
				await gate;
				return result;
			}
		);
		const interactions = vi.spyOn(discord, 'createCommandInteraction');
		const creating = runCommand(createCommand, client, discord);
		await vi.waitFor(() => expect(committed).toHaveBeenCalledOnce());
		const interaction = interactions.mock.results[0].value;
		expect(interaction.editReply).toHaveBeenCalledExactlyOnceWith(
			'Creating puzzle hunt...'
		);
		expect([...discord.serverState.messages.values()].flat()).toEqual([]);
		release();
		await creating;
		expect(interaction.editReply).toHaveBeenLastCalledWith(
			'Puzzle hunt created!'
		);
	});

	it('awaits HTTP mutation acknowledgement before reporting an added round as saved', async () => {
		await runCommand(createCommand, client, discord);
		const submitCommand = database.store.submit.bind(database.store);
		let release: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const committed = vi.fn();
		vi.spyOn(database.store, 'submit').mockImplementationOnce(
			async (scope, request) => {
				const result = await submitCommand(scope, request);
				committed();
				await gate;
				return result;
			}
		);
		const interactions = vi.spyOn(discord, 'createCommandInteraction');
		const adding = runCommand(
			'/add_round name: Pending url: https://example.test',
			client,
			discord
		);
		await vi.waitFor(() => expect(committed).toHaveBeenCalledOnce());
		const interaction = interactions.mock.results[0].value;
		expect(interaction.editReply).not.toHaveBeenCalled();
		release();
		await adding;
		expect(interaction.editReply).toHaveBeenCalledWith(
			'Round "Pending" added.'
		);
	});

	it('keeps the command model live over SSE, waits for saves, and leaves external effects to the worker', async () => {
		await runCommand(createCommand, client, discord);
		const hunt = await model();
		const channelsBefore = discord.serverState.channels.length;
		const roundReply = await runCommand(
			'/add_round name: First url: https://example.test',
			client,
			discord
		);
		expect(roundReply.editReply).toHaveBeenLastCalledWith(
			'Round "First" added.'
		);
		expect(Object.values((await active()).document.nodes)).toMatchObject([
			{ name: 'First' },
		]);
		expect(discord.serverState.channels).toHaveLength(channelsBefore);
		expect(Array.from(hunt.rounds)[0].discord).toBeUndefined();
		await backend.worker.reconcile();
		await expect
			.poll(() => Array.from(hunt.rounds)[0]?.discord)
			.toBeDefined();
		token = 'rotated-server-token';
		const puzzleReply = await runCommand(
			'/add_puzzle name: Puzzle url: https://example.test',
			client,
			discord,
			channelData(
				Array.from((await model()).rounds)[0].discord.indexChannelId
			)
		);
		expect(puzzleReply.editReply).toHaveBeenLastCalledWith(
			'Puzzle "Puzzle" added.'
		);
		expect(Object.values((await active()).document.nodes)).toHaveLength(2);
		expect(Array.from(hunt.puzzles)[0].discord).toBeUndefined();
		await backend.worker.reconcile();
		await expect
			.poll(() => Array.from(hunt.puzzles)[0]?.discord)
			.toBeDefined();
	});

	it('saves status, solve, unsolve and edits without duplicate direct logs or clear-status commands', async () => {
		const { hunt, puzzle } = await createPuzzle();
		const source = channelData(puzzle.discord.channelId);
		const log = hunt.loggingChannelIds.puzzleSolve;
		const before = (discord.serverState.messages.get(log) ?? []).length;
		await runCommand(
			'/update_status status: Thinking',
			client,
			discord,
			source
		);
		await runCommand('/solve answer: ANSWER', client, discord, source);
		let node = (await active()).document.nodes[puzzle.id];
		expect(node).toMatchObject({ answer: 'ANSWER' });
		expect(node).not.toHaveProperty('status');
		expect(node).not.toHaveProperty('lastStatusUpdate');
		expect(discord.serverState.messages.get(log)).toHaveLength(before);
		const { rows } = await database.pool.query(
			"SELECT payload->'event'->>'type' AS type FROM integration_events WHERE hunt_id = $1 AND payload->'event'->>'type' IN ('puzzle-solved', 'puzzle-status-updated') ORDER BY revision",
			[(await active()).huntId]
		);
		expect(rows).toEqual([
			{ type: 'puzzle-status-updated' },
			{ type: 'puzzle-solved' },
		]);
		await backend.worker.reconcile();
		expect(discord.serverState.messages.get(log)).toHaveLength(before + 1);
		await runCommand('/unsolve', client, discord, source);
		await runCommand(
			'/edit name new_name: Renamed',
			client,
			discord,
			source
		);
		await runCommand(
			'/edit url new_url: https://example.test/new',
			client,
			discord,
			source
		);
		await runCommand(
			'/edit sheet_id new_sheet_id: manual-sheet',
			client,
			discord,
			source
		);
		node = (await active()).document.nodes[puzzle.id];
		expect(node).toMatchObject({
			name: 'Renamed',
			url: 'https://example.test/new',
			sheetId: 'manual-sheet',
		});
		expect(node).not.toHaveProperty('answer');
	});

	it('reports a lost acknowledgement and accepts a new command without replaying the committed edit', async () => {
		await runCommand(createCommand, client, discord);
		const submit = vi.spyOn(backend.documents, 'submit');
		loseNextCommand = true;
		const [error] = await rejectCommand(
			'/add_round name: Uncertain url: https://example.test'
		);
		const retained = submit.mock.calls[0][1].commandId;
		expect(error.message).toContain((await active()).huntId);
		expect(error.message).toContain('Do not repeat the original mutation');
		expect(error.message).toContain(retained);
		expect(submit).toHaveBeenCalledOnce();
		expect(Array.from((await model()).rounds, ({ name }) => name)).toEqual([
			'Uncertain',
		]);
		await runCommand(
			'/add_round name: Next url: https://example.test',
			client,
			discord
		);
		expect(submit).toHaveBeenCalledTimes(2);
		expect(submit.mock.calls[1][1].commandId).not.toBe(retained);
		expect(
			Object.values((await active()).document.nodes)
				.map(({ name }) => name)
				.sort()
		).toEqual(['Next', 'Uncertain']);
	});

	it('refuses to reset a guild with a PostgreSQL hunt', async () => {
		await runCommand(createCommand, client, discord);
		expect((await rejectCommand('/reset_server'))[0]).toMatchObject({
			status: 409,
		});
	});

	it('repairs the whole round by either channel ID, or just the selected puzzle', async () => {
		const { puzzle, round } = await createPuzzle();
		const scope = await active();
		const category = round.discord.channelId;
		const index = round.discord.indexChannelId;
		const text = puzzle.discord.channelId;
		for (const [nodeId, value] of [
			[round.id, 'New round'],
			[puzzle.id, 'New puzzle'],
		]) {
			await submit(scope, {
				type: 'set-property',
				nodeId,
				property: 'name',
				value,
			});
		}
		const channel = (id: string) =>
			discord.getGuild().channels.cache.get(id) as TextChannel;
		// Isolate explicit repair from automatic rendering: introduce Discord-only drift.
		await settleSetupRenders();
		await channel(category).setName('drifted-category');
		await channel(index).setName('drifted-index');
		await channel(text).setName('drifted-puzzle');
		const indexPins = vi.spyOn(channel(index).messages, 'fetchPinned');
		const puzzlePins = vi.spyOn(channel(text).messages, 'fetchPinned');
		const run = async (id: string) => {
			const reply = await runCommand(
				`/resync channel: <#${id}>`,
				client,
				discord
			);
			expect(reply.editReply).toHaveBeenNthCalledWith(
				1,
				`Resyncing the puzzle or round for <#${id}>…`
			);
			expect(reply.editReply).toHaveBeenLastCalledWith(
				`Resynced the puzzle or round for <#${id}>.`
			);
		};
		await run(category);
		expect(channelData(category).name).toBe('new-round');
		expect(channelData(index).name).toBe('new-round-puzzles');
		expect(channelData(text).name).toBe('drifted-puzzle');
		expect(indexPins).toHaveBeenCalledTimes(1);
		expect(puzzlePins).not.toHaveBeenCalled();

		await channel(category).setName('drifted-again');
		await channel(index).setName('also-drifted');
		await run(index);
		expect(channelData(category).name).toBe('new-round');
		expect(channelData(index).name).toBe('new-round-puzzles');
		expect(indexPins).toHaveBeenCalledTimes(2);
		expect(puzzlePins).not.toHaveBeenCalled();

		discord.serverState.messages.get(text).find((m) => m.pinned)!.pinned =
			false;
		await run(text);
		expect(channelData(text).name).toBe('new-puzzle');
		expect(puzzlePins).toHaveBeenCalledOnce();
		expect(indexPins).toHaveBeenCalledTimes(2);
	});

	it('refreshes only the active hunt without draining its jobs or historical logs', async () => {
		const { puzzle, round, hunt } = await createPuzzle();
		const original = await active();
		const guild = discord.getGuild();
		const pending = crypto.randomUUID();
		await submit(original, {
			type: 'add',
			nodes: [
				{
					id: pending,
					type: 'puzzle',
					name: 'Pending',
					url: '',
					parentId: round.id,
				},
			],
		});
		await submit(original, {
			type: 'set-property',
			nodeId: puzzle.id,
			property: 'answer',
			value: 'BINGO',
		});
		const text = puzzle.discord.channelId;
		const index = round.discord.indexChannelId;
		const run = () => runCommand('/resync', client, discord);
		const before = await active();
		const integrations = new PostgresHuntIntegrationStore(database.pool);
		const jobs = await integrations.dueJobs(original);
		const events = await integrations.dueEvents(original);
		expect(jobs.length).toBeGreaterThan(0);
		expect(events.length).toBeGreaterThan(0);
		const other = await database.store.create(guild.id, {
			name: 'Another hunt',
			configuration: original.document.configuration,
		});
		// This selection was made outside the bot. Wait for its LISTEN notification.
		const observedSelection = () =>
			resolveHuntDescriptor(client, guild).then(
				(descriptor) => descriptor?.huntId
			);
		await expect.poll(observedSelection).toBe(other.huntId);
		await expect.poll(() => channelData(text).name).toBe('solved-puzzle');
		await (guild.channels.cache.get(text) as TextChannel).setName(
			'inactive-drift'
		);
		await run();
		expect(channelData(text).name).toBe('inactive-drift');
		expect(
			(await rejectCommand(`/resync channel: <#${text}>`))[0].message
		).toContain('not associated');
		await expect(backend.worker.resync(original, guild)).rejects.toThrow(
			'active hunt changed'
		);
		await database.store.selectActive(original);
		await expect.poll(observedSelection).toBe(original.huntId);
		const reply = await run();
		expect(reply.editReply).toHaveBeenLastCalledWith(
			'Resynced all associated channels in the active hunt.'
		);
		expect(channelData(text).name).toBe('solved-puzzle');
		expect(
			JSON.stringify(discord.serverState.messages.get(index))
		).toContain('BINGO');
		expect(await active()).toEqual(before);
		expect(await database.store.read(other)).toEqual(other);
		expect(await integrations.dueJobs(original)).toEqual(jobs);
		expect(await integrations.dueEvents(original)).toEqual(events);
		expect(
			JSON.stringify(
				discord.serverState.messages.get(
					hunt.loggingChannelIds.puzzleSolve
				)
			)
		).not.toContain('BINGO');
	});

	it('requires the admin channel, not administrator permission, and reports missing channels without widening scope', async () => {
		const { puzzle, round } = await createPuzzle();
		await settleSetupRenders();
		const id = puzzle.discord.channelId;
		const repair = vi.spyOn(backend.worker, 'resync');
		const wrongSource = await runCommand(
			'/resync',
			client,
			discord,
			channelData(id)
		);
		expect(wrongSource.editReply).toHaveBeenLastCalledWith(
			'Run /resync from the admin channel.'
		);
		expect(repair).not.toHaveBeenCalled();
		expect(resync.adminOnly).not.toBe(true);
		const interaction = await runCommand('/resync', client, discord);
		expect(interaction.editReply).toHaveBeenLastCalledWith(
			'Resynced all associated channels in the active hunt.'
		);

		const index = discord
			.getGuild()
			.channels.cache.get(round.discord.indexChannelId) as TextChannel;
		const pins = vi.spyOn(index.messages, 'fetchPinned');
		discord.getGuild().channels.cache.delete(id);
		// Discord sent an option ID but couldn't resolve it to a channel.
		const missing = discord.createCommandInteraction({
			name: 'resync',
			id: 'resync',
			options: [{ name: 'channel', type: 7, value: id }],
		});
		client.emit('interactionCreate', missing);
		await expect(client.ensurePendingWorkProcessed()).rejects.toThrow();
		expect(errors.shift()?.message).toContain(
			`Channel <#${id}> is missing`
		);
		expect(pins).not.toHaveBeenCalled();
		expect(missing.editReply).toHaveBeenCalledTimes(1); // progress, not success (test error sink)
	});

	it('starts puzzle repairs while the round index is pending and waits to report failures', async () => {
		const { puzzle, round } = await createPuzzle();
		await settleSetupRenders();
		const guild = discord.getGuild();
		const index = guild.channels.cache.get(
			round.discord.indexChannelId
		) as TextChannel;
		const text = guild.channels.cache.get(
			puzzle.discord.channelId
		) as TextChannel;
		const pins = await index.messages.fetchPinned();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const slow = vi
			.spyOn(index.messages, 'fetchPinned')
			.mockImplementationOnce(async () => {
				await gate;
				return pins;
			});
		const failed = vi
			.spyOn(text.messages, 'fetchPinned')
			.mockRejectedValueOnce(new Error('Unavailable'));
		const interactions = vi.spyOn(discord, 'createCommandInteraction');
		const pending = rejectCommand('/resync');
		try {
			await vi.waitFor(() => {
				expect(slow).toHaveBeenCalledOnce();
				expect(failed).toHaveBeenCalledOnce();
			});
			expect(
				interactions.mock.results[0].value.editReply
			).toHaveBeenCalledTimes(1);
			expect(errors).toEqual([]);
		} finally {
			release();
		}
		expect((await pending)[0].message).toContain(
			`1 of 2 resync targets failed. Could not resync <#${text.id}>`
		);
	});

	it('settles channel reparent moves after refreshing worker associations', async () => {
		const { puzzle } = await createPuzzle();
		await runCommand(
			'/add_round name: Second url: https://example.test',
			client,
			discord
		);
		await backend.worker.reconcile();
		const refreshed = await model();
		await expect
			.poll(
				() =>
					Array.from(refreshed.rounds).find(
						(round) => round.name === 'Second'
					)?.discord
			)
			.toBeDefined();
		const oldChannel = discord
			.getGuild()
			.channels.cache.get(puzzle.discord.channelId) as TextChannel;
		const second = Array.from(refreshed.rounds).find(
			(round) => round.name === 'Second'
		);
		const oldParent = oldChannel.parentId;
		const newChannel = await oldChannel.edit({
			parent: second.discord.channelId,
		});
		// Discord returns a separate update event with the previous channel snapshot.
		const previous = Object.assign(
			Object.create(Object.getPrototypeOf(oldChannel)),
			oldChannel,
			{ parentId: oldParent }
		);
		client.emit('channelUpdate', previous, newChannel);
		await client.ensurePendingWorkProcessed();
		expect((await active()).document.nodes[puzzle.id].parentId).toBe(
			second.id
		);
	});

	it('syncs browser edits over SSE and provisions edits made while the bot was stopped', async () => {
		const { hunt, puzzle } = await createPuzzle();
		const scope = await active();
		async function openTab() {
			const http = new HttpHuntDocumentClient({
				baseUrl,
				getToken: () => 'browser-token',
			});
			return { http, model: await PuzzlehuntModel.load(http, scope) };
		}
		const [first, second] = await Promise.all([openTab(), openTab()]);
		const onError = vi.fn();
		const streams = [first, second].map(({ http, model }) =>
			http.syncModel(model, { onError })
		);
		try {
			first.model.updateStatus(
				first.model.getPuzzle(puzzle.id),
				'Thinking'
			);
			await first.model.flush();
			await expect
				.poll(() => second.model.getPuzzle(puzzle.id).status)
				.toBe('Thinking');

			const log = hunt.loggingChannelIds.puzzleSolve;
			const solveMessages = () =>
				discord.serverState.messages
					.get(log)
					.filter((m) => m.content.includes('ANSWER'));
			await runCommand(
				'/solve answer: ANSWER',
				client,
				discord,
				channelData(puzzle.discord.channelId)
			);
			await backend.worker.reconcile();
			await expect
				.poll(() => second.model.getPuzzle(puzzle.id).answer)
				.toBe('ANSWER');
			expect(second.model.getPuzzle(puzzle.id).status).toBeUndefined();
			expect(solveMessages()).toHaveLength(1);

			await client.shutdown();
			const { id } = second.model.addPuzzle(
				'While offline',
				'https://example.test/offline',
				second.model.rounds[0]
			);
			await second.model.flush();
			await expect
				.poll(() => first.model.getPuzzle(id).name)
				.toBe('While offline');
			const pending = (await database.store.read(scope)).document.nodes[
				id
			];
			expect(pending).not.toHaveProperty('discord');
			expect(pending).not.toHaveProperty('sheetId');

			client = makeClient();
			const activeLookup = vi.spyOn(provider, 'getActivePuzzlehunt');
			client.emit('clientReady', client as Client<true>);
			await client.postgresStartup;
			const recovered = (await database.store.read(scope)).document.nodes[
				id
			];
			expect(recovered).toMatchObject({
				discord: { channelId: expect.any(String) },
				sheetId: expect.any(String),
			});
			for (const tab of [first, second]) {
				await expect
					.poll(() => tab.model.getPuzzle(id))
					.toEqual(recovered);
			}
			expect(activeLookup).not.toHaveBeenCalled();
			await backend.worker.reconcile();
			expect(solveMessages()).toHaveLength(1);
			expect(onError).not.toHaveBeenCalled();
		} finally {
			for (const stream of streams) {
				stream.close();
			}
			await Promise.all(streams.map((stream) => stream.done));
		}
	}, 15000);

	it('opens the inactive hunt with due jobs, not the idle active hunt, after a worker restart', async () => {
		await runCommand(createCommand, client, discord);
		const original = await active();
		await submit(original, {
			type: 'add',
			nodes: [
				{
					id: crypto.randomUUID(),
					type: 'round',
					name: 'Offline',
					url: '',
				},
			],
		});
		const seed = await database.store.create(original.guildId, {
			name: 'Unconfigured active seed',
		});
		await client.shutdown();
		client = makeClient();
		const load = vi.spyOn(provider, 'getHuntModel');
		const start = vi.spyOn(backend.worker, 'start');
		client.emit('clientReady', client as Client<true>);
		client.emit('clientReady', client as Client<true>);
		await client.postgresStartup;
		expect(start).toHaveBeenCalledOnce();
		expect(load).toHaveBeenCalled();
		expect(
			load.mock.calls.every(([scope]) => scope.huntId === original.huntId)
		).toBe(true);
		expect(
			Object.values(
				(await database.store.read(original)).document.nodes
			)[0].discord
		).toBeDefined();
		expect(await database.store.read(seed)).toEqual(seed);
		expect(errors).toEqual([]); // The idle seed doesn't require Discord configuration.
	});
});

describe('Authorized public bot metadata', () => {
	// A store write commits before the bot is guaranteed to process its LISTEN notification.
	async function waitForActiveSelection({ guildId, huntId }: HuntScope) {
		await expect
			.poll(async () => {
				const model = await provider.getActivePuzzlehunt(guildId);
				return model.committedSnapshot.huntId;
			})
			.toBe(huntId);
	}

	it('uses one warm model to add a puzzle, provision it and update both pins without a full read', async () => {
		const { round } = await createPuzzle();
		await client.shutdown();
		client = makeClient();
		client.emit('clientReady', client as Client<true>);
		await client.postgresStartup;
		const url = await metadataUrl();
		requests.length = 0;
		const poll = () =>
			fetch(url, { headers: { Authorization: 'Bearer test' } });
		expect((await poll()).status).toBe(200);
		const streams = () => requests.filter((u) => u.endsWith('/changes'));
		await vi.waitFor(() => expect(streams()).toHaveLength(1));
		expect(
			requests
				.filter((u) => !u.endsWith('/changes'))
				.map((u) => new URL(u).pathname)
		).toEqual([`/guilds/${discord.getGuild().id}/hunts/active`]);
		const warm = requests.length;
		expect((await poll()).status).toBe(200);
		expect(requests).toHaveLength(warm);
		const fullRead = vi.spyOn(database.store, 'read');
		const activeRead = vi.spyOn(database.store, 'readActive');
		const added = await runCommand(
			'/add_puzzle name: Warm url: https://example.test/warm',
			client,
			discord,
			channelData(round.discord.indexChannelId)
		);
		expect(added.editReply).toHaveBeenLastCalledWith(
			'Puzzle "Warm" added.'
		);
		expect(requests[warm]).toContain('/commands?since=');
		await backend.worker.reconcile();
		const hunt = await provider.getActivePuzzlehunt(discord.getGuild().id);
		await expect
			.poll(() => {
				const puzzle = hunt.puzzles.find((p) => p.name === 'Warm');
				if (!puzzle?.discord || !puzzle.sheetId) {
					return false;
				}
				const pinned = (channelId: string) =>
					JSON.stringify(
						discord.serverState.messages
							.get(channelId)
							?.filter((m) => m.pinned) ?? []
					);
				const index = pinned(round.discord.indexChannelId);
				const card = pinned(puzzle.discord.channelId);
				return (
					card.includes(puzzle.url) &&
					card.includes(puzzle.sheetId) &&
					index.includes(`/puzzle/${puzzle.id}`) &&
					index.includes(puzzle.name)
				);
			})
			.toBe(true);
		expect(fullRead).not.toHaveBeenCalled();
		expect(activeRead).not.toHaveBeenCalled();
		expect(streams()).toHaveLength(1);
	});

	it('throttles metadata before Discord authorization without throttling liveness', async () => {
		const authorize = vi.fn(async () => undefined);
		const url = await metadataUrl(
			authorize,
			createRequestLimits({ ipRequestsPerMinute: 2 })
		);
		const headers = { Authorization: 'Bearer test' };
		for (let i = 0; i < 2; i++) {
			expect((await fetch(url, { headers })).status).toBe(401);
		}
		await expectQuota(await fetch(url, { headers }));
		expect(authorize).toHaveBeenCalledTimes(2);
		const request = globalThis.fetch;
		const discordGet = vi
			.spyOn(globalThis, 'fetch')
			.mockRejectedValue(new Error('Unexpected Discord lookup'));
		const mutual = new URL('/api/discord/userId/mutualGuilds', url);
		await expectQuota(await request(mutual, { headers }));
		expect(discordGet).not.toHaveBeenCalled();
		expect((await request(new URL('/liveness', url))).status).toBe(200);
	});

	it('shares the user quota across bot routes and tokens, but not users on the same IP', async () => {
		const authorize = vi.fn(async (token: string) =>
			token === 'second-user' ? '22' : '11'
		);
		const url = await metadataUrl(
			authorize,
			createRequestLimits({ userRequestsPerMinute: 1 })
		);
		const mutual = new URL('/api/discord/userId/mutualGuilds', url).href;
		const load = vi
			.spyOn(client.puzzlehuntProvider, 'getActivePuzzlehunt')
			.mockResolvedValue(undefined);
		const request = globalThis.fetch;
		const get = (endpoint: string, token: string) =>
			request(endpoint, {
				headers: { Authorization: `Bearer ${token}` },
			});
		const discordGet = vi
			.spyOn(globalThis, 'fetch')
			.mockRejectedValue(new Error('Unexpected Discord lookup'));

		expect((await get(url, 'first-token')).status).toBe(404); // No active hunt
		expect(load).toHaveBeenCalledOnce();
		discordGet.mockResolvedValueOnce(Response.json({ id: '11' }));
		await expectQuota(await get(mutual, 'renewed-token'));
		expect(discordGet).toHaveBeenCalledExactlyOnceWith(
			'https://discord.com/api/v10/users/@me',
			expect.anything()
		);

		discordGet
			.mockResolvedValueOnce(Response.json({ id: '22' }))
			.mockResolvedValueOnce(
				Response.json([{ id: discord.getGuild().id }])
			);
		expect((await get(mutual, 'second-user')).status).toBe(200);
		await expectQuota(await get(url, 'second-user'));
		expect(authorize).toHaveBeenCalledTimes(2);
		expect(load).toHaveBeenCalledOnce();
		expect(discordGet).toHaveBeenCalledTimes(3);
	});

	it('authorizes before looking up active hunts or loading models', async () => {
		const authorize = vi.fn(async () => undefined);
		const url = await metadataUrl(authorize);
		const activeRead = vi.spyOn(backend.documents, 'readActive');
		const load = vi.spyOn(client.puzzlehuntProvider, 'getActivePuzzlehunt');
		expect((await fetch(url)).status).toBe(401);
		expect(authorize).not.toHaveBeenCalled();
		expect(
			(
				await fetch(url, {
					headers: { Authorization: 'Bearer unauthorized' },
				})
			).status
		).toBe(401);
		expect(authorize).toHaveBeenCalledOnce();
		expect(activeRead).not.toHaveBeenCalled();
		expect(load).not.toHaveBeenCalled();
	});

	it('returns only the exact active hunt descriptor even when it has no log channels', async () => {
		await runCommand(createCommand, client, discord);
		const original = await active();
		const { loggingChannelIds: _, ...configuration } =
			original.document.configuration;
		const next = await database.store.create(original.guildId, {
			name: 'Selected later',
			configuration,
		});
		await waitForActiveSelection(next);
		const load = vi.spyOn(client.puzzlehuntProvider, 'getActivePuzzlehunt');
		const response = await fetch(await metadataUrl(), {
			headers: { Authorization: 'Bearer member' },
		});
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			backend: 'postgres',
			guildId: next.guildId,
			huntId: next.huntId,
			name: 'Selected later',
			configuration,
		});
		expect(load).toHaveBeenCalledWith(next.guildId);
	});

	it('distinguishes incomplete, missing and service-unavailable hunts', async () => {
		const url = await metadataUrl();
		const get = () =>
			fetch(url, { headers: { Authorization: 'Bearer member' } });
		expect((await get()).status).toBe(404);
		await runCommand(createCommand, client, discord);
		const incomplete = await database.store.create(discord.getGuild().id, {
			name: 'Incomplete',
		});
		await waitForActiveSelection(incomplete);
		expect((await get()).status).toBe(409);
		await database.pool.query('DELETE FROM active_hunts');
		// Raw SQL bypasses the selection-change notification.
		client.puzzlehuntProvider.invalidateActive(discord.getGuild().id);
		expect((await get()).status).toBe(404);
		vi.spyOn(backend.documents, 'readActive').mockRejectedValueOnce(
			new Error('Unavailable')
		);
		expect((await get()).status).toBe(503);
	});

	async function publishLegacyPin() {
		const admin = await discord
			.getGuild()
			.channels.create({ name: 'belle-bot-admin' });
		const legacy = {
			name: 'Legacy hunt',
			indexId: 'index',
			allPuzzlesRoleId: 'role',
			googleFolderId: 'folder',
			fluidFileId: 'legacy-file',
		};
		const message = await admin.send(JSON.stringify(legacy));
		await message.pin();
		return { admin, message };
	}

	it('uses the active PostgreSQL hunt for commands and website metadata without changing the Fluid pin', async () => {
		const { admin, message } = await publishLegacyPin();
		// Members can also pin ordinary messages; neither is hunt metadata.
		await (await admin.send('Hunt notes')).pin();
		const fetchPins = vi.spyOn(admin.messages, 'fetchPinned');
		const { guildId, huntId } = await database.store.create(
			discord.getGuild().id,
			{
				name: 'Imported hunt',
				configuration: {
					googleFolderId: 'saved-folder',
					indexId: snowflake('100'),
					allPuzzlesRoleId: snowflake('101'),
					loggingChannelIds: {
						puzzleAdd: snowflake('102'),
						puzzleSolve: snowflake('103'),
						puzzleStatusUpdate: snowflake('104'),
					},
				},
			}
		);
		const response = await fetch(await metadataUrl(), {
			headers: { Authorization: 'Bearer test' },
		});
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			backend: 'postgres',
			guildId,
			huntId,
			name: 'Imported hunt',
			configuration: { googleFolderId: 'saved-folder' },
		});
		await runCommand(
			'/add_round name: Pilot url: https://example.test',
			client,
			discord
		);
		const saved = await database.store.read({ guildId, huntId });
		expect(Object.values(saved.document.nodes)).toMatchObject([
			{ name: 'Pilot' },
		]);
		expect(fetchPins).not.toHaveBeenCalled();
		expect(discord.serverState.messages.get(admin.id)).toContainEqual(
			expect.objectContaining({
				id: message.id,
				content: message.content,
				pinned: true,
			})
		);
	});

	it('reports a missing PostgreSQL hunt even if the admin channel has an old pin', async () => {
		const { admin } = await publishLegacyPin();
		const fetchPins = vi.spyOn(admin.messages, 'fetchPinned');
		const load = vi.spyOn(client.puzzlehuntProvider, 'getPuzzlehunt');
		const url = await metadataUrl();
		const poll = () =>
			fetch(url, {
				headers: { Authorization: 'Bearer member' },
			});
		expect((await poll()).status).toBe(404);
		expect(fetchPins).not.toHaveBeenCalled();
		expect(load).not.toHaveBeenCalled();
	});

	it('rejects guilds outside the bot allow list before metadata resolution', async () => {
		const url = await metadataUrl();
		client.isGuildAllowed = () => false;
		expect(
			(await fetch(url, { headers: { Authorization: 'Bearer member' } }))
				.status
		).toBe(404);
	});
});
