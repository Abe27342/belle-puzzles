import type { PGlite } from '@electric-sql/pglite';
import {
	singleConnectionPool,
	startInProcessPostgres,
} from '../fixtures/pglite.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PostgresPuzzlehuntStore } from '../../postgres/store.js';
import { PostgresHuntIntegrationStore } from '../../postgres/integration-store.js';
import { PuzzlehuntModel } from '../../model/puzzlehunt.js';
import type { HuntDatabasePool } from '../../postgres/store.js';
import type {
	HuntCommand,
	HuntIntegrationCommand,
	HuntScope,
	Snowflake,
} from '../../document.js';
import type { HuntIntegrationTarget } from '../../postgres/integrations.js';
import {
	applyHuntStateUpdate,
	HuntCommandError,
	validateHuntDocument,
	projectHuntDocument,
	snowflake,
} from '../../document.js';

const id = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const scope: HuntScope = { huntId: id(1), guildId: snowflake('guild') };
const rootId = id(10);
const puzzleId = id(11);
let database: PGlite;
let store: PostgresPuzzlehuntStore;
let integrations: PostgresHuntIntegrationStore;
let failEventInsert = false;
let failWorkCompletion = false;

function instrumentedPool(onQuery?: (text: string) => void): HuntDatabasePool {
	return singleConnectionPool((text, values) => {
		onQuery?.(text);
		if (
			(failEventInsert &&
				text.includes('INSERT INTO integration_events')) ||
			(failWorkCompletion &&
				text.includes('UPDATE integration_jobs SET completed_at'))
		) {
			return database.query('SELECT 1 / 0');
		}
		return database.query(text, values);
	});
}

const submit = (commandId: number, command: HuntCommand) =>
	store.submit(scope, { commandId: id(commandId), command });

async function workId(
	nodeId: string,
	target: HuntIntegrationTarget,
	sourceCommandId = 100
): Promise<string> {
	const { rows } = await database.query<{ id: string }>(
		`SELECT id FROM integration_jobs
		 WHERE hunt_id = $1 AND command_id = $2 AND node_id = $3 AND target = $4`,
		[scope.huntId, id(sourceCommandId), nodeId, target]
	);
	expect(rows).toHaveLength(1);
	return rows[0].id;
}

async function complete(result: HuntIntegrationCommand, sourceCommandId = 100) {
	return integrations.completeJob(
		scope,
		await workId(
			result.nodeId,
			result.property === 'discord' ? 'discord' : 'google',
			sourceCommandId
		),
		result
	);
}

async function seed(target = scope) {
	const command: HuntCommand = {
		type: 'add',
		nodes: [
			{
				id: rootId,
				type: 'round',
				name: 'Root',
				url: '',
				parentId: undefined,
			},
			{
				id: puzzleId,
				type: 'puzzle',
				name: 'Puzzle',
				url: '',
				parentId: rootId,
			},
		],
	};
	await store.submit(target, { commandId: id(100), command });
}

async function dependentCounts({ huntId }: HuntScope) {
	const counts: number[] = [];
	for (const table of [
		'hunt_nodes',
		'hunt_changes',
		'command_receipts',
		'integration_jobs',
		'integration_events',
	]) {
		const { rows } = await database.query<{ count: number }>(
			`SELECT count(*)::int AS count FROM ${table} WHERE hunt_id = $1`,
			[huntId]
		);
		counts.push(rows[0].count);
	}
	return counts;
}

beforeAll(async () => {
	({ database } = await startInProcessPostgres());
}, 30000);

beforeEach(async () => {
	await database.exec('TRUNCATE hunts CASCADE');
	await database.query(
		`INSERT INTO hunts (id, guild_id, name, schema_version) VALUES ($1, $2, 'Hunt', 1)`,
		[scope.huntId, scope.guildId]
	);
	failEventInsert = false;
	failWorkCompletion = false;
	const pool = instrumentedPool();
	store = new PostgresPuzzlehuntStore(pool);
	integrations = new PostgresHuntIntegrationStore(pool);
});

afterAll(async () => {
	await database?.close();
});

describe('PostgreSQL hunt store', () => {
	it('creates independent hunts, selects them, and preserves open and reopened older models', async () => {
		await seed();
		await submit(101, {
			type: 'update-configuration',
			configuration: { googleFolderId: 'old-folder' },
		});
		await submit(102, {
			type: 'set-property',
			nodeId: puzzleId,
			property: 'answer',
			value: 'OLD ANSWER',
		});
		const previous = await store.read(scope);
		const open = await PuzzlehuntModel.load(store, scope);
		const retained = await database.query(
			'SELECT * FROM command_receipts ORDER BY command_id'
		);
		const configuration = {
			googleFolderId: 'new-folder',
			indexId: snowflake('new-index'),
			allPuzzlesRoleId: snowflake('new-role'),
			loggingChannelIds: {
				puzzleAdd: snowflake('add'),
				puzzleSolve: snowflake('solve'),
				puzzleStatusUpdate: snowflake('status'),
			},
		};
		const created = await store.create(scope.guildId, {
			name: 'Next hunt',
			configuration,
		});
		expect(created.huntId).not.toBe(scope.huntId);
		expect(created).toMatchObject({
			guildId: scope.guildId,
			revision: 0,
			document: { name: 'Next hunt', configuration, nodes: {} },
		});
		expect(await store.readActive(scope.guildId)).toEqual(created);
		expect(await store.read(created)).toEqual(created);
		expect(await store.read(scope)).toEqual(previous);
		expect(
			(
				await database.query(
					'SELECT * FROM command_receipts ORDER BY command_id'
				)
			).rows
		).toEqual(retained.rows);
		expect(open.committedSnapshot).toEqual(previous);

		open.addRound('Still belongs to the old hunt', '');
		await open.flush();
		expect(await store.read(created)).toEqual(created);
		const selected = await store.selectActive(scope);
		expect(selected).toEqual(open.committedSnapshot);
		expect(await store.readActive(scope.guildId)).toEqual(selected);
		const reopened = await PuzzlehuntModel.load(store, scope);
		expect(reopened.committedSnapshot).toEqual(selected);
		expect(selected.document.nodes[puzzleId]).toMatchObject({
			answer: 'OLD ANSWER',
		});
		expect(selected.document.configuration).toEqual({
			googleFolderId: 'old-folder',
		});
		expect(await store.selectActive(scope)).toEqual(selected);
		expect(await store.read(created)).toEqual(created);
	});

	it('lists only the requested guild, including inactive hunts and guilds with no selection', async () => {
		expect(await store.list(scope.guildId)).toEqual({
			guildId: scope.guildId,
			hunts: [{ huntId: scope.huntId, name: 'Hunt', active: false }],
		});
		const created = await store.create(scope.guildId, {
			name: 'Next hunt',
		});
		const foreign = await store.create('another-guild', {
			name: 'Private',
		});
		expect(await store.readActive(foreign.guildId)).toEqual(foreign);
		expect(await store.list(scope.guildId)).toEqual({
			guildId: scope.guildId,
			hunts: [
				{ huntId: scope.huntId, name: 'Hunt', active: false },
				{ huntId: created.huntId, name: 'Next hunt', active: true },
			],
		});
		await store.selectActive(scope);
		expect((await store.list(scope.guildId)).hunts).toEqual([
			{ huntId: scope.huntId, name: 'Hunt', active: true },
			{ huntId: created.huntId, name: 'Next hunt', active: false },
		]);
		expect(await store.list('empty-guild')).toEqual({
			guildId: 'empty-guild',
			hunts: [],
		});
	});

	it('leaves both guild selections intact after missing, invalid, or cross-guild selection', async () => {
		const current = await store.selectActive(scope);
		const foreign = await store.create('another-guild', {
			name: 'Private',
		});
		for (const huntId of [id(999), foreign.huntId]) {
			await expect(
				store.selectActive({ ...scope, huntId })
			).rejects.toMatchObject({
				code: 'not-found',
			});
		}
		await expect(
			store.selectActive({ ...scope, huntId: 'invalid' })
		).rejects.toMatchObject({
			code: 'invalid-command',
		});
		await expect(
			store.selectActive({
				...scope,
				guildId: snowflake('empty-guild'),
			})
		).rejects.toMatchObject({ code: 'not-found' });
		await expect(store.readActive('empty-guild')).rejects.toMatchObject({
			code: 'not-found',
		});
		expect(await store.readActive(scope.guildId)).toEqual(current);
		expect(await store.readActive(foreign.guildId)).toEqual(foreign);
	});

	it('deletes only the specified inactive hunt, including its history and pending integrations', async () => {
		const current = await store.create(scope.guildId, { name: 'Current' });
		const foreign = await store.create('another-guild', {
			name: 'Private',
		});
		// Even before seeding dependent data the active pointer restricts deletion.
		await expect(
			database.query('DELETE FROM hunts WHERE id = $1', [current.huntId])
		).rejects.toMatchObject({ code: '23503', table: 'active_hunts' });
		for (const hunt of [scope, current, foreign]) {
			await seed(hunt);
		}
		const counts = await dependentCounts(scope);
		expect(counts.every((count) => count > 0)).toBe(true);
		const currentBefore = await store.read(current);
		const foreignBefore = await store.read(foreign);

		await expect(
			store.deleteHunt({ ...scope, guildId: foreign.guildId })
		).rejects.toMatchObject({ code: 'not-found' });
		await expect(
			store.deleteHunt({ ...scope, huntId: 'bad' })
		).rejects.toMatchObject({ code: 'invalid-command' });
		await expect(store.deleteHunt(current)).rejects.toMatchObject({
			code: 'conflict',
		});
		await store.deleteHunt(scope);
		await expect(store.deleteHunt(scope)).rejects.toMatchObject({
			code: 'not-found',
		});
		await expect(store.read(scope)).rejects.toMatchObject({
			code: 'not-found',
		});
		expect((await store.list(scope.guildId)).hunts).toEqual([
			{ huntId: current.huntId, name: 'Current', active: true },
		]);
		expect(await dependentCounts(scope)).toEqual(counts.map(() => 0));
		expect(await dependentCounts(current)).toEqual(counts);
		expect(await dependentCounts(foreign)).toEqual(counts);
		expect(await store.readActive(current.guildId)).toEqual(currentBefore);
		expect(await store.readActive(foreign.guildId)).toEqual(foreignBefore);
	});

	it('rolls back the purge if a foreign key prevents the final hunt deletion', async () => {
		await seed();
		const before = await store.read(scope);
		const counts = await dependentCounts(scope);
		await database.exec(
			'CREATE TABLE test_hold (hunt_id uuid REFERENCES hunts(id))'
		);
		try {
			await database.query('INSERT INTO test_hold VALUES ($1)', [
				scope.huntId,
			]);
			await expect(store.deleteHunt(scope)).rejects.toMatchObject({
				code: '23503',
			});
			expect(await store.read(scope)).toEqual(before);
			expect(await dependentCounts(scope)).toEqual(counts);
		} finally {
			await database.exec('DROP TABLE test_hold');
		}
	});

	it('rolls back creation and selection together when the active pointer cannot be written', async () => {
		const other = await store.create(scope.guildId, { name: 'Other' });
		const current = await store.selectActive(scope);
		const before = await store.list(scope.guildId);
		await database.exec(
			`ALTER TABLE active_hunts ADD CONSTRAINT test_selection_failure CHECK (hunt_id = '${scope.huntId}')`
		);
		try {
			await expect(
				store.create(scope.guildId, { name: 'Must not persist' })
			).rejects.toThrow();
			await expect(store.selectActive(other)).rejects.toThrow();
			expect(await store.list(scope.guildId)).toEqual(before);
			expect(await store.readActive(scope.guildId)).toEqual(current);
		} finally {
			await database.exec(
				'ALTER TABLE active_hunts DROP CONSTRAINT test_selection_failure'
			);
		}
	});

	it('rejects invalid creation arguments without changing hunts or the active selection', async () => {
		const current = await store.selectActive(scope);
		await expect(
			store.create(scope.guildId, { name: ' \t ' })
		).rejects.toMatchObject({
			code: 'invalid-command',
		});
		await expect(store.create('', { name: 'Hunt' })).rejects.toMatchObject({
			code: 'invalid-command',
		});
		expect(await store.readActive(scope.guildId)).toEqual(current);
		expect((await store.list(scope.guildId)).hunts).toHaveLength(1);
	});

	it('maps SQL NULL root parents to undefined in snapshots and deltas', async () => {
		await seed();
		const { rows } = await database.query(
			'SELECT parent_id FROM hunt_nodes WHERE hunt_id = $1 AND id = $2',
			[scope.huntId, rootId]
		);
		expect(rows).toEqual([{ parent_id: null }]);
		const snapshot = await store.read(scope);
		expect(snapshot.document.nodes[rootId].parentId).toBeUndefined();
		validateHuntDocument(JSON.parse(JSON.stringify(snapshot.document)));
		const update = await store.readUpdates(scope, 0);
		if (update.type !== 'delta') {
			throw new Error('Expected initial additions as a delta.');
		}
		expect(
			update.delta.upsertNodes.find((node) => node.id === rootId).parentId
		).toBeUndefined();
	});

	it('returns only affected final-state nodes and deletion IDs across a revision interval', async () => {
		await seed();
		const base = await store.read(scope);
		await submit(101, {
			type: 'set-property',
			property: 'name',
			nodeId: puzzleId,
			value: 'First',
		});
		await submit(102, {
			type: 'set-property',
			property: 'name',
			nodeId: puzzleId,
			value: 'Last',
		});
		const update = await store.readUpdates(scope, base.revision);
		expect(update.type).toBe('delta');
		if (update.type !== 'delta') {
			throw new Error('Expected delta.');
		}
		expect(update.delta.upsertNodes).toHaveLength(1);
		expect(update.delta.upsertNodes[0].name).toBe('Last');
		expect(applyHuntStateUpdate(base, update)).toEqual(
			await store.read(scope)
		);
		await submit(103, { type: 'delete', nodeId: rootId });
		const deleted = await store.readUpdates(scope, base.revision);
		if (deleted.type !== 'delta') {
			throw new Error('Expected delta.');
		}
		expect(deleted.delta.upsertNodes).toEqual([]);
		expect(deleted.delta.deletedNodeIds).toEqual([rootId, puzzleId]);
		expect(applyHuntStateUpdate(base, deleted).document.nodes).toEqual({});
	});

	it('tracks empty revisions, includes metadata, and returns empty updates at the current revision', async () => {
		await seed();
		await submit(101, {
			type: 'move',
			nodeId: rootId,
			parentId: undefined,
		});
		await database.query(
			'UPDATE hunts SET name = \'Metadata\', configuration = \'{"indexId":"index"}\' WHERE id = $1',
			[scope.huntId]
		);
		const update = await store.readUpdates(scope, 1);
		if (update.type !== 'delta') {
			throw new Error('Expected delta.');
		}
		expect(update.delta).toMatchObject({
			baseRevision: 1,
			revision: 2,
			name: 'Metadata',
			configuration: { indexId: 'index' },
			upsertNodes: [],
			deletedNodeIds: [],
		});
		expect(await store.readRevision(scope)).toBe(2);
		expect(await store.readUpdates(scope, 2)).toMatchObject({
			type: 'delta',
			delta: { baseRevision: 2, revision: 2, upsertNodes: [] },
		});
	});

	it.each(['round', 'puzzle'] as const)(
		'covers a same-parent %s move with an empty delta that preserves sibling order',
		async (type) => {
			await seed();
			await submit(101, {
				type: 'add',
				nodes: [
					{
						id: id(12),
						type: 'round',
						name: 'Nested',
						url: '',
						parentId: rootId,
					},
					{
						id: id(13),
						type: 'puzzle',
						name: 'Sibling',
						url: '',
						parentId: rootId,
					},
				],
			});
			const base = await store.read(scope);
			await submit(102, {
				type: 'move',
				nodeId: type === 'round' ? id(12) : puzzleId,
				parentId: rootId,
			});
			const update = await store.readUpdates(scope, base.revision);
			expect(update).toMatchObject({
				type: 'delta',
				delta: {
					baseRevision: base.revision,
					revision: base.revision + 1,
					upsertNodes: [],
					deletedNodeIds: [],
				},
			});
			const current = applyHuntStateUpdate(base, update);
			expect(current.document).toEqual(base.document);
			expect(current).toEqual(await store.read(scope));
		}
	);
	it('retains 1000 revisions without expiring receipts or integration events, with explicit fallback for gaps', async () => {
		await seed();
		await database.query(
			'INSERT INTO hunt_changes SELECT $1, r, ARRAY[]::uuid[] FROM generate_series(2, 1001) r',
			[scope.huntId]
		);
		await database.query('UPDATE hunts SET revision = 1001 WHERE id = $1', [
			scope.huntId,
		]);
		await submit(101, {
			type: 'move',
			nodeId: rootId,
			parentId: undefined,
		});
		const { rows } = await database.query<{ count: number }>(
			'SELECT count(*)::int AS count FROM hunt_changes'
		);
		expect(rows[0].count).toBe(1000);
		expect((await store.readUpdates(scope, 1)).type).toBe('snapshot');
		expect((await store.readUpdates(scope, 2)).type).toBe('delta');
		expect((await store.readUpdates(scope, 1003)).type).toBe('snapshot');
		await database.query('DELETE FROM hunt_changes WHERE revision = 500');
		expect((await store.readUpdates(scope, 2)).type).toBe('snapshot');
		const receipt = await submit(100, {
			type: 'add',
			nodes: [
				{
					id: rootId,
					type: 'round',
					name: 'Root',
					url: '',
					parentId: undefined,
				},
				{
					id: puzzleId,
					type: 'puzzle',
					name: 'Puzzle',
					url: '',
					parentId: rootId,
				},
			],
		});
		expect(receipt).toMatchObject({
			replayed: true,
			receipt: { committedRevision: 1 },
			snapshot: { revision: 1002 },
		});
		expect(
			(await database.query('SELECT * FROM integration_events')).rows
		).toHaveLength(2);
	});

	it('does not turn a different synchronization cursor into a fresh retry', async () => {
		await seed();
		const request = {
			commandId: id(101),
			command: {
				type: 'set-property' as const,
				property: 'answer' as const,
				nodeId: puzzleId,
				value: 'FIRST',
			},
		};
		await store.submit(scope, request);
		await submit(102, {
			type: 'set-property',
			property: 'answer',
			nodeId: puzzleId,
			value: 'LATER',
		});
		const result = await store.submit(scope, request);
		expect(result).toMatchObject({
			replayed: true,
			receipt: { committedRevision: 2 },
		});
		const update = await store.readUpdates(scope, 2);
		if (update.type !== 'delta') {
			throw new Error('Expected delta.');
		}
		expect(update.delta.upsertNodes[0]).toMatchObject({
			answer: 'LATER',
		});
		expect(await store.readRevision(scope)).toBe(3);
	});

	it('rolls synchronization tracking back with failed integration intent', async () => {
		failEventInsert = true;
		await expect(seed()).rejects.toThrow();
		expect(
			(await database.query('SELECT * FROM hunt_changes')).rows
		).toEqual([]);
		expect(await store.readRevision(scope)).toBe(0);
		await expect(
			store.readUpdates({ ...scope, guildId: snowflake('other') }, 0)
		).rejects.toMatchObject({ code: 'not-found' });
		await expect(store.readUpdates(scope, -1)).rejects.toMatchObject({
			code: 'invalid-command',
		});
	});

	it('resolves an active hunt and its document within the requested guild', async () => {
		await seed();
		await database.query(
			'INSERT INTO active_hunts (guild_id, hunt_id) VALUES ($1, $2)',
			[scope.guildId, scope.huntId]
		);
		expect(await store.readActive(scope.guildId)).toEqual(
			await store.read(scope)
		);
		await expect(store.readActive('other-guild')).rejects.toMatchObject({
			code: 'not-found',
		});
	});

	it('reports a missing active selection rather than choosing an arbitrary hunt', async () => {
		await expect(store.readActive(scope.guildId)).rejects.toMatchObject({
			code: 'not-found',
		});
	});

	it('commits overlapping adds and independent assignments without replacing stale documents', async () => {
		await seed();
		await Promise.all([
			submit(101, {
				type: 'add',
				nodes: [
					{
						id: id(12),
						type: 'puzzle',
						name: 'A',
						url: '',
						parentId: rootId,
					},
				],
			}),
			submit(102, {
				type: 'add',
				nodes: [
					{
						id: id(13),
						type: 'puzzle',
						name: 'B',
						url: '',
						parentId: rootId,
					},
				],
			}),
		]);
		await Promise.all([
			submit(103, {
				type: 'set-property',
				property: 'name',
				nodeId: puzzleId,
				value: 'Renamed',
			}),
			submit(104, {
				type: 'set-property',
				property: 'url',
				nodeId: puzzleId,
				value: 'https://example.com',
			}),
		]);
		const current = await store.read(scope);
		expect(current.revision).toBe(5);
		expect(Object.keys(current.document.nodes)).toHaveLength(4);
		expect(current.document.nodes[puzzleId]).toMatchObject({
			name: 'Renamed',
			url: 'https://example.com',
		});
		const { rows } = await database.query<{
			node_id: string;
			source_revision: number;
		}>('SELECT * FROM integration_jobs ORDER BY source_revision');
		expect(rows).toHaveLength(11);
		expect(rows.map((row) => row.source_revision)).toEqual([
			1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5,
		]);
		expect(rows.filter((row) => row.node_id === rootId)).toHaveLength(1);
	});

	it('does not reapply a retry after a newer solve, including after reconstructing the store', async () => {
		await seed();
		await submit(101, {
			type: 'set-property',
			property: 'status',
			nodeId: puzzleId,
			value: 'Working',
		});
		const first = await submit(102, {
			type: 'set-property',
			property: 'answer',
			nodeId: puzzleId,
			value: 'FIRST',
		});
		await submit(103, {
			type: 'set-property',
			property: 'answer',
			nodeId: puzzleId,
			value: 'LAST',
		});
		store = new PostgresPuzzlehuntStore(instrumentedPool());
		const retried = await submit(102, {
			type: 'set-property',
			property: 'answer',
			nodeId: puzzleId,
			value: 'FIRST',
		});
		expect(retried.replayed).toBe(true);
		expect(retried.receipt).toEqual(first.receipt);
		expect(retried.snapshot.revision).toBe(4);
		expect(retried.snapshot.document.nodes[puzzleId]).toMatchObject({
			answer: 'LAST',
		});
		expect(retried.snapshot.document.nodes[puzzleId]).not.toHaveProperty(
			'status'
		);
		expect(retried.snapshot.document.nodes[puzzleId]).not.toHaveProperty(
			'lastStatusUpdate'
		);
		const { rows } = await database.query<{
			payload: { event: { type: string } };
		}>('SELECT payload FROM integration_events');
		expect(
			rows.filter((row) => row.payload.event.type === 'puzzle-solved')
		).toHaveLength(2);
	});

	it('deduplicates equivalent JSON command objects but rejects key reuse for a different intent', async () => {
		await seed();
		await submit(101, {
			type: 'set-property',
			property: 'name',
			nodeId: puzzleId,
			value: 'New',
		});
		const retry = await submit(101, {
			value: 'New',
			nodeId: puzzleId,
			type: 'set-property',
			property: 'name',
		});
		expect(retry.replayed).toBe(true);
		await expect(
			submit(101, {
				type: 'set-property',
				property: 'name',
				nodeId: puzzleId,
				value: 'Different',
			})
		).rejects.toMatchObject({ code: 'conflict' });
		expect((await store.read(scope)).revision).toBe(2);
	});

	it('rolls back document, receipt, and queued work when durable event recording fails', async () => {
		failEventInsert = true;
		await expect(seed()).rejects.toThrow('division by zero');
		failEventInsert = false;
		expect((await store.read(scope)).revision).toBe(0);
		expect((await store.read(scope)).document.nodes).toEqual({});
		for (const table of [
			'hunt_nodes',
			'hunt_changes',
			'command_receipts',
			'integration_jobs',
			'integration_events',
		]) {
			const { rows } = await database.query(`SELECT * FROM ${table}`);
			expect(rows).toEqual([]);
		}
		await seed();
		expect((await store.read(scope)).revision).toBe(1);
	});

	it('bulk inserts independent work and ordered events without duplicating retries', async () => {
		const queries: string[] = [];
		store = new PostgresPuzzlehuntStore(
			instrumentedPool((text) => queries.push(text))
		);
		const configuration = { googleFolderId: 'folder' };
		await submit(99, {
			type: 'update-configuration',
			configuration,
		});
		await seed();
		expect(
			queries.filter((text) =>
				text.includes('INSERT INTO integration_jobs')
			)
		).toHaveLength(1);
		expect(
			queries.filter((text) =>
				text.includes('INSERT INTO integration_events')
			)
		).toHaveLength(1);
		const before = await database.query<{
			id: string;
			node_id: string;
			target: string;
			kind: string;
			payload: {
				node: { id: string };
				configuration: { googleFolderId: string };
			};
		}>('SELECT * FROM integration_jobs ORDER BY node_id, target');
		expect(before.rows).toMatchObject([
			{
				node_id: rootId,
				target: 'discord',
				kind: 'ensure-discord-association',
				payload: { node: { id: rootId } },
			},
			{
				node_id: puzzleId,
				target: 'discord',
				kind: 'ensure-discord-association',
			},
			{
				node_id: puzzleId,
				target: 'google',
				kind: 'ensure-google-sheet',
			},
		]);
		expect(
			before.rows.every(
				(row) =>
					row.payload.configuration.googleFolderId ===
					configuration.googleFolderId
			)
		).toBe(true);
		expect(
			(
				await database.query(
					'SELECT ordinal, payload FROM integration_events ORDER BY ordinal'
				)
			).rows
		).toMatchObject([
			{
				ordinal: 0,
				payload: {
					event: { type: 'node-added', node: { id: rootId } },
					configuration,
				},
			},
			{
				ordinal: 1,
				payload: {
					event: { type: 'node-added', node: { id: puzzleId } },
					configuration,
				},
			},
		]);
		await seed();
		expect(
			(
				await database.query(
					'SELECT * FROM integration_jobs ORDER BY node_id, target'
				)
			).rows
		).toEqual(before.rows);
		await submit(101, {
			type: 'move',
			nodeId: rootId,
			parentId: undefined,
		});
		expect(
			queries.filter((text) =>
				text.includes('INSERT INTO integration_jobs')
			)
		).toHaveLength(1);
		expect(
			queries.filter((text) =>
				text.includes('INSERT INTO integration_events')
			)
		).toHaveLength(1);
	});

	it('commits partial success without completing other nodes, services, or later work', async () => {
		await seed();
		await submit(101, {
			type: 'add',
			nodes: [
				{
					id: id(12),
					type: 'puzzle',
					name: 'Other puzzle',
					url: '',
					parentId: rootId,
				},
			],
		});
		const finishedId = await workId(puzzleId, 'discord');
		await submit(102, {
			type: 'set-property',
			property: 'name',
			nodeId: puzzleId,
			value: 'Newer',
		});
		const result = await complete({
			type: 'set-property',
			property: 'discord',
			nodeId: puzzleId,
			value: {
				channelId: snowflake('channel'),
				roleId: snowflake('role'),
			},
		});
		expect(result.snapshot.document.nodes[puzzleId]).toMatchObject({
			name: 'Newer',
			discord: { channelId: 'channel', roleId: 'role' },
		});
		const { rows } = await database.query<{
			id: string;
			completed_at: unknown;
		}>('SELECT * FROM integration_jobs');
		expect(rows).toHaveLength(7);
		expect(
			rows.filter((row) => row.completed_at !== null).map((row) => row.id)
		).toEqual([finishedId]);
		expect(rows.filter((row) => row.completed_at === null)).toHaveLength(6);
	});

	it('queues only missing associations and still records events for provisioned nodes', async () => {
		await seed();
		const targetsFor = async (commandId: number) =>
			(
				await database.query<{ target: HuntIntegrationTarget }>(
					'SELECT target FROM integration_jobs WHERE hunt_id = $1 AND command_id = $2 ORDER BY target',
					[scope.huntId, id(commandId)]
				)
			).rows.map((row) => row.target);
		const rename = (commandId: number, nodeId: string) =>
			submit(commandId, {
				type: 'set-property',
				property: 'name',
				nodeId,
				value: `Renamed ${commandId}`,
			});
		await complete({
			type: 'set-property',
			property: 'sheetId',
			nodeId: puzzleId,
			value: 'sheet',
		});
		await rename(101, puzzleId);
		expect(await targetsFor(101)).toEqual(['discord']);

		const discord = {
			channelId: snowflake('channel'),
			roleId: snowflake('role'),
		};
		await complete({
			type: 'set-property',
			property: 'discord',
			nodeId: puzzleId,
			value: discord,
		});
		await rename(102, puzzleId);
		expect(await targetsFor(102)).toEqual([]);
		await complete({
			type: 'set-property',
			property: 'discord',
			nodeId: rootId,
			value: {
				...discord,
				channelId: snowflake('category'),
				indexChannelId: snowflake('index'),
			},
		});
		await rename(103, rootId);
		expect(await targetsFor(103)).toEqual([]);
		await submit(104, {
			type: 'set-property',
			property: 'status',
			nodeId: puzzleId,
			value: 'Working',
		});
		expect(await targetsFor(104)).toEqual([]);
		expect(
			(
				await database.query(
					'SELECT payload FROM integration_events WHERE hunt_id = $1 AND command_id = $2',
					[scope.huntId, id(104)]
				)
			).rows
		).toMatchObject([
			{ payload: { event: { type: 'puzzle-status-updated' } } },
		]);

		await submit(105, {
			type: 'set-property',
			property: 'sheetId',
			nodeId: puzzleId,
			value: null,
		});
		expect(
			(await store.read(scope)).document.nodes[puzzleId]
		).not.toHaveProperty('sheetId');
		expect(await targetsFor(105)).toEqual(['google']);
		const restored = await complete(
			{
				type: 'set-property',
				property: 'sheetId',
				nodeId: puzzleId,
				value: 'new-sheet',
			},
			105
		);
		expect(restored.snapshot.document.nodes[puzzleId]).toMatchObject({
			sheetId: 'new-sheet',
		});
	});

	it('does not replay a Google result or reschedule completed work after a later result', async () => {
		await seed();
		const command = {
			type: 'set-property',
			property: 'sheetId',
			nodeId: puzzleId,
			value: 'first-sheet',
		} as const;
		const originalWorkId = await workId(puzzleId, 'google');
		const first = await complete(command);
		await submit(102, {
			...command,
			value: 'later-sheet',
		});
		const retried = await integrations.completeJob(
			scope,
			originalWorkId,
			command
		);
		expect(retried.replayed).toBe(true);
		expect(retried.receipt).toEqual(first.receipt);
		expect(retried.snapshot.revision).toBe(3);
		expect(retried.snapshot.document.nodes[puzzleId]).toMatchObject({
			sheetId: 'later-sheet',
		});
		expect(
			(
				await database.query(
					'SELECT id FROM integration_jobs WHERE completed_at IS NOT NULL ORDER BY source_revision'
				)
			).rows
		).toEqual([{ id: originalWorkId }]);
		expect(
			(await database.query('SELECT * FROM command_receipts')).rows
		).toHaveLength(3);
		expect(
			(await database.query('SELECT * FROM integration_events')).rows
		).toHaveLength(2);
	});

	it('rolls association, revision, receipt, and change tracking back if work completion fails', async () => {
		await seed();
		const pendingId = await workId(puzzleId, 'google');
		failWorkCompletion = true;
		await expect(
			complete({
				type: 'set-property',
				property: 'sheetId',
				nodeId: puzzleId,
				value: 'sheet',
			})
		).rejects.toThrow('division by zero');
		failWorkCompletion = false;
		expect((await store.read(scope)).revision).toBe(1);
		expect(
			(await store.read(scope)).document.nodes[puzzleId]
		).not.toHaveProperty('sheetId');
		expect(
			(await database.query('SELECT * FROM command_receipts')).rows
		).toHaveLength(1);
		expect(
			(await database.query('SELECT * FROM hunt_changes')).rows
		).toHaveLength(1);
		expect(
			(
				await database.query(
					'SELECT completed_at FROM integration_jobs WHERE id = $1',
					[pendingId]
				)
			).rows
		).toEqual([{ completed_at: null }]);
		await complete({
			type: 'set-property',
			property: 'sheetId',
			nodeId: puzzleId,
			value: 'sheet',
		});
		expect((await store.read(scope)).revision).toBe(2);
	});

	it('rejects mismatched results and retries with a different result', async () => {
		await seed();
		const pendingId = await workId(puzzleId, 'google');
		await expect(
			integrations.completeJob(scope, pendingId, {
				type: 'set-property',
				property: 'discord',
				nodeId: puzzleId,
				value: {
					channelId: snowflake('channel'),
					roleId: snowflake('role'),
				},
			})
		).rejects.toMatchObject({ code: 'invalid-command' });
		await expect(
			integrations.completeJob(scope, pendingId, {
				type: 'set-property',
				property: 'sheetId',
				nodeId: rootId,
				value: 'sheet',
			})
		).rejects.toMatchObject({ code: 'invalid-command' });
		await expect(
			integrations.completeJob(scope, id(999))
		).rejects.toMatchObject({ code: 'not-found' });
		await complete({
			type: 'set-property',
			property: 'sheetId',
			nodeId: puzzleId,
			value: 'sheet',
		});
		await expect(
			integrations.completeJob(scope, pendingId, {
				type: 'set-property',
				property: 'sheetId',
				nodeId: puzzleId,
				value: 'different-sheet',
			})
		).rejects.toMatchObject({ code: 'conflict' });
	});

	it('enforces hunt/guild ownership and preserves durable deletion snapshots', async () => {
		await seed();
		const otherGuildId = snowflake('other-guild');
		const wrongScope = { ...scope, guildId: otherGuildId };
		await expect(store.read(wrongScope)).rejects.toMatchObject({
			code: 'not-found',
		});
		await expect(
			store.submit(wrongScope, {
				commandId: id(101),
				command: { type: 'delete', nodeId: rootId },
			})
		).rejects.toMatchObject({ code: 'not-found' });
		await expect(
			integrations.completeJob(
				wrongScope,
				await workId(puzzleId, 'discord')
			)
		).rejects.toMatchObject({ code: 'not-found' });
		await expect(
			database.query(
				'INSERT INTO active_hunts (guild_id, hunt_id) VALUES ($1, $2)',
				[otherGuildId, scope.huntId]
			)
		).rejects.toThrow();
		await complete({
			type: 'set-property',
			property: 'discord',
			nodeId: puzzleId,
			value: {
				channelId: snowflake('channel'),
				roleId: snowflake('role'),
			},
		});
		await submit(103, { type: 'delete', nodeId: rootId });
		expect((await store.read(scope)).document.nodes).toEqual({});
		const { rows } = await database.query<{
			payload: { event: { node: { discord?: { channelId: string } } } };
		}>(
			`SELECT payload FROM integration_events WHERE payload->'event'->>'type' = 'node-deleted'`
		);
		expect(rows).toHaveLength(2);
		expect(
			rows.some(
				(row) => row.payload.event.node.discord?.channelId === 'channel'
			)
		).toBe(true);
	});

	it('does not retain reservations for deleted node IDs', async () => {
		await seed();
		const staleWorkId = await workId(rootId, 'discord');
		await submit(101, { type: 'delete', nodeId: rootId });
		const result = await submit(102, {
			type: 'add',
			nodes: [
				{
					id: rootId,
					type: 'round',
					name: 'New round',
					url: '',
					parentId: undefined,
				},
			],
		});
		expect(result.snapshot.document.nodes[rootId].name).toBe('New round');
		expect(result.snapshot.revision).toBe(3);
		await expect(
			integrations.completeJob(scope, staleWorkId, {
				type: 'set-property',
				property: 'discord',
				nodeId: rootId,
				value: {
					channelId: snowflake('stale-category'),
					roleId: snowflake('role'),
					indexChannelId: snowflake('index'),
				},
			})
		).rejects.toMatchObject({ code: 'conflict' });
		expect(
			(await store.read(scope)).document.nodes[rootId]
		).not.toHaveProperty('discord');
		expect(
			(
				await database.query(
					'SELECT count(*)::int AS count FROM integration_jobs WHERE cancelled_at IS NOT NULL'
				)
			).rows
		).toEqual([{ count: 3 }]);
		expect(await workId(rootId, 'discord', 102)).not.toBe(staleWorkId);
	});

	it('assigns a database status timestamp rather than accepting a client clock', async () => {
		await seed();
		const result = await submit(101, {
			type: 'set-property',
			property: 'status',
			nodeId: puzzleId,
			value: 'Working',
		});
		const node = result.snapshot.document.nodes[puzzleId];
		expect(node.type).toBe('puzzle');
		if (node.type !== 'puzzle') {
			throw new Error('Expected a puzzle');
		}
		expect(Number.isSafeInteger(node.lastStatusUpdate)).toBe(true);
		expect(node.lastStatusUpdate).toBeGreaterThan(0);
		expect(node.status).toBe('Working');
	});

	it('round-trips normalized properties into the existing snapshot and view shapes', async () => {
		await seed();
		await submit(101, {
			type: 'add',
			nodes: [
				{
					id: id(12),
					type: 'round',
					name: 'Nested',
					url: '',
					parentId: rootId,
				},
				{
					id: id(13),
					type: 'puzzle',
					name: 'Nested puzzle',
					url: '',
					parentId: id(12),
				},
			],
		});
		await submit(102, {
			type: 'set-property',
			property: 'sheetId',
			nodeId: puzzleId,
			value: 'sheet',
		});
		await submit(103, {
			type: 'set-property',
			property: 'answer',
			nodeId: puzzleId,
			value: 'ANSWER',
		});
		await submit(104, {
			type: 'set-property',
			property: 'status',
			nodeId: puzzleId,
			value: 'Rechecking',
		});
		await complete({
			type: 'set-property',
			property: 'discord',
			nodeId: puzzleId,
			value: {
				channelId: snowflake('puzzle-channel'),
				roleId: snowflake('puzzle-role'),
			},
		});
		const committed = await complete({
			type: 'set-property',
			property: 'discord',
			nodeId: rootId,
			value: {
				channelId: snowflake('category'),
				roleId: snowflake('round-role'),
				indexChannelId: snowflake('index'),
			},
		});
		const snapshot = await store.read(scope);
		expect(snapshot).toEqual(committed.snapshot);
		expect(snapshot.document.nodes[puzzleId]).toMatchObject({
			answer: 'ANSWER',
			status: 'Rechecking',
			sheetId: 'sheet',
			discord: {
				channelId: snowflake('puzzle-channel'),
				roleId: 'puzzle-role',
			},
		});
		const view = projectHuntDocument(snapshot);
		expect(view.rootRounds.map((node) => node.id)).toEqual([rootId]);
		expect(
			view.childrenIndex.childrenOf(rootId).map((node) => node.id)
		).toEqual([puzzleId, id(12)]);
		expect(
			view.childrenIndex.childrenOf(id(12)).map((node) => node.id)
		).toEqual([id(13)]);
		const { rows } = await database.query(
			`SELECT type, parent_id, answer, status, sheet_id, discord_channel_id
			 FROM hunt_nodes WHERE hunt_id = $1 AND id = $2`,
			[scope.huntId, puzzleId]
		);
		expect(rows).toEqual([
			{
				type: 'puzzle',
				parent_id: rootId,
				answer: 'ANSWER',
				status: 'Rechecking',
				sheet_id: 'sheet',
				discord_channel_id: 'puzzle-channel',
			},
		]);
		await submit(107, {
			type: 'set-property',
			property: 'sheetId',
			nodeId: puzzleId,
			value: null,
		});
		await submit(108, {
			type: 'set-property',
			property: 'status',
			nodeId: puzzleId,
			value: null,
		});
		const cleared = await submit(109, {
			type: 'set-property',
			property: 'answer',
			value: null,
			nodeId: puzzleId,
		});
		const reread = await store.read(scope);
		expect(reread).toEqual(cleared.snapshot);
		expect(reread.document.nodes[puzzleId]).toEqual({
			id: puzzleId,
			type: 'puzzle',
			name: 'Puzzle',
			url: '',
			parentId: rootId,
			position: 0,
			discord: { channelId: 'puzzle-channel', roleId: 'puzzle-role' },
		});
	});

	it('updates only changed node rows', async () => {
		await seed();
		const versions = async () =>
			(
				await database.query<{ id: string; version: string }>(
					`SELECT id, xmin::text AS version FROM hunt_nodes WHERE hunt_id = $1 ORDER BY id`,
					[scope.huntId]
				)
			).rows;
		const before = await versions();
		await submit(101, {
			type: 'set-property',
			property: 'name',
			nodeId: puzzleId,
			value: 'Changed',
		});
		const after = await versions();
		expect(after[0]).toEqual(before[0]);
		expect(after[1].version).not.toBe(before[1].version);
	});

	it('rejects a competing reparenting command that would create a cycle', async () => {
		await seed();
		await submit(101, {
			type: 'add',
			nodes: [
				{
					id: id(12),
					type: 'round',
					name: 'Other',
					url: '',
					parentId: undefined,
				},
			],
		});
		const results = await Promise.allSettled([
			submit(102, { type: 'move', nodeId: rootId, parentId: id(12) }),
			submit(103, { type: 'move', nodeId: id(12), parentId: rootId }),
		]);
		expect(results.map((result) => result.status)).toEqual([
			'fulfilled',
			'rejected',
		]);
		if (results[1].status !== 'rejected') {
			throw new Error('Expected the competing move to fail.');
		}
		expect(results[1].reason).toMatchObject({ code: 'invalid-command' });
		const snapshot = await store.read(scope);
		expect(snapshot.revision).toBe(3);
		expect(snapshot.document.nodes[rootId].parentId).toBe(id(12));
		expect(snapshot.document.nodes[id(12)].parentId).toBeUndefined();
		validateHuntDocument(snapshot.document);
	});
});

describe('normalized puzzlehunt schema', () => {
	it.each([
		{
			name: 'unknown node types',
			assignment: "type = 'unknown'",
			nodeId: puzzleId,
			code: '23514',
		},
		{
			name: 'missing names',
			assignment: 'name = NULL',
			nodeId: puzzleId,
			code: '23502',
		},
		{
			name: 'puzzles without parents',
			assignment: 'parent_id = NULL',
			nodeId: puzzleId,
			code: '23514',
		},
		{
			name: 'puzzle parents',
			assignment: `parent_id = '${puzzleId}'`,
			nodeId: rootId,
			code: '23503',
		},
		{
			name: 'missing parents',
			assignment: `parent_id = '${id(999)}'`,
			nodeId: puzzleId,
			code: '23503',
		},
		{
			name: 'self-parenting',
			assignment: `parent_id = '${rootId}'`,
			nodeId: rootId,
			code: '23514',
		},
		{
			name: 'negative positions',
			assignment: 'position = -1',
			nodeId: puzzleId,
			code: '23514',
		},
		{
			name: 'unsafe positions',
			assignment: 'position = 9007199254740992',
			nodeId: puzzleId,
			code: '23514',
		},
		{
			name: 'round answers',
			assignment: "answer = 'ANSWER'",
			nodeId: rootId,
			code: '23514',
		},
		{
			name: 'round sheets',
			assignment: "sheet_id = 'sheet'",
			nodeId: rootId,
			code: '23514',
		},
		{
			name: 'round statuses',
			assignment: "status = 'Working', last_status_update = 12",
			nodeId: rootId,
			code: '23514',
		},
		{
			name: 'status without a timestamp',
			assignment: "status = 'Working'",
			nodeId: puzzleId,
			code: '23514',
		},
		{
			name: 'timestamp without status',
			assignment: 'last_status_update = 12',
			nodeId: puzzleId,
			code: '23514',
		},
		{
			name: 'negative timestamps',
			assignment: "status = 'Working', last_status_update = -1",
			nodeId: puzzleId,
			code: '23514',
		},
		{
			name: 'unsafe timestamps',
			assignment:
				"status = 'Working', last_status_update = 9007199254740992",
			nodeId: puzzleId,
			code: '23514',
		},
		{
			name: 'partial Discord associations',
			assignment: "discord_channel_id = 'channel'",
			nodeId: puzzleId,
			code: '23514',
		},
		{
			name: 'round associations without an index',
			assignment:
				"discord_channel_id = 'category', discord_role_id = 'role'",
			nodeId: rootId,
			code: '23514',
		},
		{
			name: 'puzzle index channels',
			assignment:
				"discord_channel_id = 'channel', discord_role_id = 'role', discord_index_channel_id = 'index'",
			nodeId: puzzleId,
			code: '23514',
		},
	])(
		'rejects $name even for direct SQL writes',
		async ({ assignment, nodeId, code }) => {
			await seed();
			await expect(
				database.query(
					`UPDATE hunt_nodes SET ${assignment} WHERE hunt_id = $1 AND id = $2`,
					[scope.huntId, nodeId]
				)
			).rejects.toMatchObject({ code });
		}
	);

	it('rejects cross-hunt parent references', async () => {
		await seed();
		await database.query(
			`INSERT INTO hunts (id, guild_id, name, schema_version) VALUES ($1, 'other-guild', 'Other', 1)`,
			[id(2)]
		);
		await database.query(
			`INSERT INTO hunt_nodes (hunt_id, id, type, name, url, position)
			 VALUES ($1, $2, 'round', 'Other root', '', 0)`,
			[id(2), id(12)]
		);
		await expect(
			database.query(
				`UPDATE hunt_nodes SET parent_id = $3 WHERE hunt_id = $1 AND id = $2`,
				[scope.huntId, puzzleId, id(12)]
			)
		).rejects.toMatchObject({ code: '23503' });
	});

	it.each([
		{ name: 'root positions', nodeId: id(12), parentId: null, position: 0 },
		{
			name: 'child positions',
			nodeId: id(12),
			parentId: rootId,
			position: 0,
		},
		{ name: 'node IDs', nodeId: rootId, parentId: null, position: 9 },
	])('rejects duplicate $name', async ({ nodeId, parentId, position }) => {
		await seed();
		await expect(
			database.query(
				`INSERT INTO hunt_nodes (hunt_id, id, type, name, url, parent_id, position)
			 VALUES ($1, $2, 'round', 'New', '', $3, $4)`,
				[scope.huntId, nodeId, parentId, position]
			)
		).rejects.toMatchObject({ code: '23505' });
	});

	it('rejects invalid UUIDs and deleting a parent while children reference it', async () => {
		await seed();
		await expect(
			database.query(
				`INSERT INTO hunt_nodes (hunt_id, id, type, name, url, position)
			 VALUES ($1, 'not-a-uuid', 'round', 'Invalid', '', 9)`,
				[scope.huntId]
			)
		).rejects.toMatchObject({ code: '22P02' });
		await expect(
			database.query(
				`DELETE FROM hunt_nodes WHERE hunt_id = $1 AND id = $2`,
				[scope.huntId, rootId]
			)
		).rejects.toMatchObject({ code: '23503' });
	});

	it('preserves the safe integer upper bound when reading bigint properties', async () => {
		await seed();
		await database.query(
			`UPDATE hunt_nodes SET position = 9007199254740991,
			 status = 'Working', last_status_update = 9007199254740991
			 WHERE hunt_id = $1 AND id = $2`,
			[scope.huntId, puzzleId]
		);
		const node = (await store.read(scope)).document.nodes[puzzleId];
		expect(node.position).toBe(Number.MAX_SAFE_INTEGER);
		if (node.type !== 'puzzle') {
			throw new Error('Expected a puzzle.');
		}
		expect(node.lastStatusUpdate).toBe(Number.MAX_SAFE_INTEGER);
	});
});
