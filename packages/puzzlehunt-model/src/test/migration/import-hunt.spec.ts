import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { snowflake, type HuntDocument } from '../../document.js';
import { importFluidHunt } from '../../migration/import-hunt.js';
import { startLocalPostgres } from '../fixtures/postgres.js';

let database: Awaited<ReturnType<typeof startLocalPostgres>>;
beforeAll(async () => {
	database = await startLocalPostgres();
}, 60000);
afterAll(async () => {
	await database?.close();
}, 30000);
beforeEach(async () => {
	await database.reset();
});

const guildId = snowflake('100');
const source = {
	endpoint: 'https://fluid.example.invalid',
	tenantId: 'tenant-a',
	documentId: 'file-a',
};
const root = '00000000-0000-4000-8000-000000000001';
const otherRoot = '00000000-0000-4000-8000-000000000002';
const round = '00000000-0000-4000-8000-000000000003';
const puzzle = '00000000-0000-4000-8000-000000000004';
const emptyPuzzle = '00000000-0000-4000-8000-000000000005';
const document: HuntDocument = {
	name: "Synthetic guild's hunt",
	configuration: {
		googleFolderId: 'test-folder',
		indexId: snowflake('101'),
		allPuzzlesRoleId: snowflake('102'),
		loggingChannelIds: {
			puzzleAdd: snowflake('103'),
			puzzleSolve: snowflake('104'),
			puzzleStatusUpdate: snowflake('105'),
		},
	},
	// Children come first and positions are deliberately sparse.
	nodes: {
		[puzzle]: {
			id: puzzle,
			type: 'puzzle',
			parentId: round,
			position: 9,
			name: "What's next?",
			url: 'https://example.invalid/p',
			answer: 'MiXeD',
			sheetId: 'sheet',
			status: 'Solved',
			lastStatusUpdate: 1740000000001,
			discord: { channelId: snowflake('201'), roleId: snowflake('202') },
		},
		[emptyPuzzle]: {
			id: emptyPuzzle,
			type: 'puzzle',
			parentId: root,
			position: 2,
			name: '',
			url: '',
			sheetId: '',
			answer: '',
			status: '',
			lastStatusUpdate: 0,
		},
		[round]: {
			id: round,
			type: 'round',
			parentId: root,
			position: 0,
			name: 'Nested',
			url: 'https://example.invalid/r',
			discord: {
				channelId: snowflake('301'),
				roleId: snowflake('302'),
				indexChannelId: snowflake('303'),
			},
		},
		[root]: { id: root, type: 'round', position: 8, name: 'Root', url: '' },
		[otherRoot]: {
			id: otherRoot,
			type: 'round',
			position: 1,
			name: 'First',
			url: '',
		},
	},
};
const input = { guildId, source, document };

async function effects() {
	const { rows } = await database.pool.query(
		`SELECT (SELECT count(*)::int FROM hunt_changes) AS changes,
		        (SELECT count(*)::int FROM command_receipts) AS receipts,
		        (SELECT count(*)::int FROM integration_jobs) AS jobs,
		        (SELECT count(*)::int FROM integration_events) AS events`
	);
	return rows[0];
}
const noEffects = { changes: 0, receipts: 0, jobs: 0, events: 0 };

it('round-trips every field and position at revision zero with no schema or outbox writes', async () => {
	// This role cannot create/alter schema objects or write commands, changes or work.
	const client = await database.pool.connect();
	let result: Awaited<ReturnType<typeof importFluidHunt>>;
	try {
		await client.query(`
			CREATE ROLE test_import_writer;
			GRANT SELECT, INSERT ON hunts, hunt_nodes, active_hunts TO test_import_writer;
			SET ROLE test_import_writer
		`);
		result = await importFluidHunt(
			{
				connect: async () => ({
					query: (text, values) => client.query(text, values),
					release() {},
				}),
			},
			input
		);
	} finally {
		client.release(true); // Never lend this restricted session to other tests.
	}
	const { huntId } = result;
	expect(result).toEqual({ huntId, active: true, status: 'imported' });
	expect(await database.store.readActive(guildId)).toEqual({
		guildId,
		huntId,
		revision: 0,
		schemaVersion: 1,
		document,
	});
	const { rows } = await database.pool.query(
		'SELECT source_provenance FROM hunts WHERE id = $1',
		[huntId]
	);
	expect(rows).toEqual([{ source_provenance: { fluid: source } }]);
	expect(await effects()).toEqual(noEffects);
});

it('reruns report the original hunt without changing current data or reselecting it', async () => {
	const { huntId } = await importFluidHunt(database.pool, input);
	const scope = { guildId, huntId };
	await database.store.submit(scope, {
		commandId: crypto.randomUUID(),
		command: {
			type: 'set-property',
			nodeId: puzzle,
			property: 'name',
			value: 'After cutover',
		},
	});
	const active = await database.store.create(guildId, { name: 'New hunt' });
	const before = await effects();
	const retry = {
		...input,
		document: { name: 'Another export', nodes: {}, configuration: {} },
	};
	expect(await importFluidHunt(database.pool, retry)).toEqual({
		huntId,
		status: 'already-imported',
		active: false,
	});
	expect(await database.store.read(scope)).toMatchObject({
		revision: 1,
		document: {
			name: document.name,
			nodes: { [puzzle]: { name: 'After cutover' } },
		},
	});
	expect((await database.store.readActive(guildId)).huntId).toBe(
		active.huntId
	);
	await database.pool.query('DELETE FROM active_hunts WHERE guild_id = $1', [
		guildId,
	]);
	expect((await importFluidHunt(database.pool, retry)).active).toBe(false);
	expect(
		(await database.store.list(guildId)).hunts.filter((hunt) => hunt.active)
	).toEqual([]);
	expect(await effects()).toEqual(before);
});

it('matches by guild and full Fluid identity only, preserving an existing active hunt', async () => {
	const active = await database.store.create(guildId, {
		name: document.name,
	});
	const noTenant = {
		endpoint: source.endpoint,
		documentId: source.documentId,
	};
	const results = [];
	for (const identity of [
		source,
		noTenant,
		{ ...source, endpoint: 'https://other.example.invalid' },
		{ ...source, documentId: 'file-b' },
		{ ...source, tenantId: 'tenant-b' },
	]) {
		const result = await importFluidHunt(database.pool, {
			...input,
			source: identity,
		});
		expect(result).toMatchObject({ active: false, status: 'imported' });
		results.push(result.huntId);
	}
	expect(new Set(results).size).toBe(5);
	expect(
		await importFluidHunt(database.pool, { ...input, source: noTenant })
	).toEqual({
		huntId: results[1],
		status: 'already-imported',
		active: false,
	});
	expect(
		await importFluidHunt(database.pool, { ...input, guildId: '999' })
	).toMatchObject({
		status: 'imported',
		active: true,
	});
	expect((await database.store.readActive(guildId)).huntId).toBe(
		active.huntId
	);
	expect(await effects()).toEqual(noEffects);
});

it('serializes concurrent imports of one source across native connections', async () => {
	const results = await Promise.all(
		Array.from({ length: 5 }, () => importFluidHunt(database.pool, input))
	);
	expect(results.filter((r) => r.status === 'imported')).toHaveLength(1);
	expect(results.filter((r) => r.status === 'already-imported')).toHaveLength(
		4
	);
	expect(new Set(results.map((r) => r.huntId)).size).toBe(1);
	expect(results.every((r) => r.active)).toBe(true);
	expect((await database.store.list(guildId)).hunts).toHaveLength(1);
	expect(await effects()).toEqual(noEffects);
});

it('does not override a concurrent normal creation and selection', async () => {
	const [imported, created] = await Promise.all([
		importFluidHunt(database.pool, input),
		database.store.create(guildId, { name: 'Explicitly selected' }),
	]);
	expect(imported.status).toBe('imported');
	expect((await database.store.readActive(guildId)).huntId).toBe(
		created.huntId
	);
});

it('rejects an ambiguous source instead of guessing based on the active hunt or name', async () => {
	const { huntId } = await importFluidHunt(database.pool, input);
	await database.pool.query(
		`INSERT INTO hunts (id, guild_id, name, schema_version, source_provenance)
		 SELECT $1, guild_id, 'Archived copy', schema_version, source_provenance || '{"note":"copy"}'::jsonb
		 FROM hunts WHERE id = $2`,
		[crypto.randomUUID(), huntId]
	);
	await expect(importFluidHunt(database.pool, input)).rejects.toThrow(
		/ambiguous/i
	);
	expect((await database.store.list(guildId)).hunts).toHaveLength(2);
	expect((await database.store.readActive(guildId)).huntId).toBe(huntId);
	expect(await effects()).toEqual(noEffects);
});

it('rolls back the hunt, earlier node levels and any selection on a database failure', async () => {
	// Legal in a JS string but PostgreSQL cannot store U+0000 in text.
	const nodes = {
		...document.nodes,
		[puzzle]: { ...document.nodes[puzzle], name: 'bad\0text' },
	};
	await expect(
		importFluidHunt(database.pool, {
			...input,
			document: { ...document, nodes },
		})
	).rejects.toMatchObject({ code: '22P05' });
	const { rows } = await database.pool.query(
		`SELECT (SELECT count(*)::int FROM hunts) AS hunts,
		        (SELECT count(*)::int FROM hunt_nodes) AS nodes,
		        (SELECT count(*)::int FROM active_hunts) AS selections`
	);
	expect(rows).toEqual([{ hunts: 0, nodes: 0, selections: 0 }]);
	expect(await effects()).toEqual(noEffects);
	expect(await importFluidHunt(database.pool, input)).toMatchObject({
		status: 'imported',
		active: true,
	});
});
