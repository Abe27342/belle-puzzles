import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { validateExportDirectory } from '../../migration/export-directory.js';
import { importExportDirectory } from '../../migration/import-directory.js';
import { startInProcessPostgres } from '../fixtures/pglite.js';

let directory: string;
beforeEach(async () => {
	directory = await mkdtemp(join(tmpdir(), 'belle-dry-run-'));
});
afterEach(async () => {
	await rm(directory, { recursive: true, force: true });
});

function fixture(guildId = '111', exportId = crypto.randomUUID()) {
	const header = {
		format: 'belle-puzzlehunt-export',
		schemaVersion: 1,
		exportId,
	};
	const guild = { id: guildId, name: 'Test guild' };
	const metadata = {
		name: 'Test hunt',
		fluidFileId: `file-${guildId}`,
		googleFolderId: 'folder',
		indexId: '333',
		allPuzzlesRoleId: '444',
	};
	const fluid = {
		endpoint: 'https://example.invalid',
		tenantId: 'test-tenant',
	};
	const adminMessage = {
		channelId: '555',
		messageId: '666',
		authorId: '999',
		pinnedAt: '2025-01-01T00:00:00Z',
		editedAt: '2025-01-01T00:00:00Z',
		content: JSON.stringify(metadata),
	};
	const entry = {
		guild,
		status: 'exported',
		file: `${guildId}.json`,
		metadata,
		adminMessage,
	};
	const manifest = {
		...header,
		status: 'finished',
		complete: true,
		guildDiscoveryComplete: true,
		counts: { discovered: 2, exported: 1, noHunt: 1, failed: 0 },
		failures: [] as unknown[],
		source: { discordBotId: '999', fluid },
		guilds: [
			entry,
			{ guild: { id: '222', name: 'No hunt here' }, status: 'no-hunt' },
		],
	};
	const roundId = crypto.randomUUID();
	const puzzleId = crypto.randomUUID();
	const snapshot = {
		...header,
		capturedAt: '2025-01-01T00:00:00Z',
		source: {
			guild,
			fluid: {
				...fluid,
				documentId: metadata.fluidFileId,
				model: '@fluid-experimental/tree',
				writeFormat: '0.1.1',
			},
			adminMessage,
		},
		metadata,
		state: {
			guildId: guild.id,
			nodes: [
				{
					type: 'round',
					id: roundId,
					name: 'Round',
					url: '',
					childIds: [puzzleId],
				},
				{
					type: 'puzzle',
					id: puzzleId,
					name: 'Puzzle',
					url: '',
					parentId: roundId,
				},
			],
			rootIds: [roundId],
		},
	};
	return { manifest, entry, snapshot };
}

const write = (name: string, value: unknown) =>
	writeFile(join(directory, name), JSON.stringify(value));

it.each(['.', 'nonexistent'])(
	'explains the required input when %s has no manifest',
	async (name) => {
		const path = join(directory, name);
		await expect(validateExportDirectory(path)).rejects.toThrow(
			`No export manifest at ${join(
				path,
				'manifest.json'
			)}. Pass the directory containing an existing export`
		);
		expect(await readdir(directory)).toEqual([]);
	}
);

it('accepts a complete v1 inventory without log channels, leaves inputs untouched and writes no files', async () => {
	const { manifest, snapshot } = fixture();
	await write('manifest.json', manifest);
	await write('111.json', snapshot);
	expect(await validateExportDirectory(directory)).toEqual({
		ok: true,
		exportId: manifest.exportId,
		inventoryIssues: [],
		guilds: [
			{
				guildId: '111',
				status: 'valid',
				rounds: 1,
				puzzles: 1,
				loggingConfigured: false,
			},
			{ guildId: '222', status: 'no-hunt' },
		],
	});
	expect((await readdir(directory)).sort()).toEqual([
		'111.json',
		'manifest.json',
	]);
	expect(await readFile(join(directory, '111.json'), 'utf8')).toBe(
		JSON.stringify(snapshot)
	);
	expect(await readFile(join(directory, 'manifest.json'), 'utf8')).toBe(
		JSON.stringify(manifest)
	);
});

it.each(['export', 'guild', 'document', 'pin', 'filename'])(
	'rejects mixed or inconsistent %s identity',
	async (field) => {
		const { manifest, entry, snapshot } = fixture();
		switch (field) {
			case 'export':
				snapshot.exportId = crypto.randomUUID();
				break;
			case 'guild':
				snapshot.state.guildId = '222';
				break;
			case 'document':
				snapshot.source.fluid.documentId = 'file-B';
				break;
			case 'pin':
				snapshot.source.adminMessage = {
					...entry.adminMessage,
					content: '{}',
				};
				break;
			case 'filename':
				entry.file = '../another-export/111.json';
				break;
		}
		await write('manifest.json', manifest);
		await write('111.json', snapshot);
		expect(await validateExportDirectory(directory)).toMatchObject({
			ok: false,
			guilds: [
				{ guildId: '111', status: 'blocked' },
				{ guildId: '222', status: 'no-hunt' },
			],
		});
	}
);

it('reports failed and duplicate guilds, incomplete discovery, and count mismatches', async () => {
	const { manifest, entry, snapshot } = fixture();
	manifest.guilds.push(entry, {
		guild: { id: '777', name: 'Unknown' },
		status: 'failed',
	});
	manifest.guildDiscoveryComplete = false;
	manifest.complete = false;
	await write('manifest.json', manifest);
	await write('111.json', snapshot);
	const result = await validateExportDirectory(directory);
	expect(result.ok).toBe(false);
	expect(result.inventoryIssues).toHaveLength(2);
	expect(result.guilds.map((g) => g.status)).toEqual([
		'blocked',
		'no-hunt',
		'blocked',
		'blocked',
	]);
});

it('does not print private snapshot contents in a JSON parsing error', async () => {
	const { manifest } = fixture();
	await write('manifest.json', manifest);
	await writeFile(
		join(directory, '111.json'),
		'sensitive incomplete document'
	);
	const report = await validateExportDirectory(directory);
	expect(report.guilds[0]).toMatchObject({
		status: 'blocked',
		reason: '111.json is not valid JSON.',
	});
	expect(JSON.stringify(report)).not.toContain('sensitive');
});

it('imports verified hunts in a finished mixed inventory, reports failures and skips reruns', async () => {
	const { manifest, snapshot } = fixture();
	manifest.guilds.unshift({
		guild: { id: '333', name: 'Unexported' },
		status: 'failed',
	});
	manifest.complete = false;
	manifest.counts.failed++;
	manifest.counts.discovered++;
	await write('manifest.json', manifest);
	await write('111.json', snapshot);
	const { pool, database } = await startInProcessPostgres();
	try {
		for (const status of ['imported', 'already-imported']) {
			const report = await importExportDirectory(pool, directory);
			expect(report).toMatchObject({
				ok: false,
				guilds: [
					{ guildId: '333', status: 'blocked' },
					{ guildId: '111', status, active: true },
					{ guildId: '222', status: 'no-hunt' },
				],
			});
			expect(JSON.stringify(report)).not.toContain('Test hunt');
		}
	} finally {
		await database.close();
	}
});

it('writes only requested guilds, and later skips the pilot when expanding the batch', async () => {
	// Adjacent synthetic IDs above Number.MAX_SAFE_INTEGER must remain distinct.
	const base = 10n ** 18n;
	const pilot = fixture(String(base + 1n));
	const other = fixture(String(base + 2n), pilot.manifest.exportId);
	const ids = [pilot.entry.guild.id, other.entry.guild.id];
	const { manifest } = pilot;
	manifest.guilds.push(other.entry, {
		guild: { id: '333', name: 'Failed' },
		status: 'failed',
	});
	manifest.complete = false;
	manifest.counts = { discovered: 4, exported: 2, noHunt: 1, failed: 1 };
	await write('manifest.json', manifest);
	await write(pilot.entry.file, pilot.snapshot);
	await write(other.entry.file, other.snapshot);
	const { pool, database } = await startInProcessPostgres();
	try {
		const report = await importExportDirectory(pool, directory, [ids[0]]);
		expect(report).toMatchObject({
			ok: true,
			guilds: [{ guildId: ids[0], status: 'imported' }],
		});
		expect(
			(await database.query('SELECT guild_id FROM hunts')).rows
		).toEqual([{ guild_id: ids[0] }]);
		expect(await importExportDirectory(pool, directory, ids)).toMatchObject(
			{
				ok: true,
				guilds: [
					{ guildId: ids[0], status: 'already-imported' },
					{ guildId: ids[1], status: 'imported' },
				],
			}
		);
	} finally {
		await database.close();
	}
});

it.each([
	{ ids: ['111', '999'], error: 'Guild 999 is not in the export manifest' },
	{ ids: ['111', '222'], error: 'No hunt was exported' },
	{ ids: ['111', '1e2'], error: 'Expected a numeric Discord guild ID' },
	{ ids: [], error: 'The guild selection is empty' },
])(
	'rejects an invalid selection ($ids) before connecting',
	async ({ ids, error }) => {
		const { manifest, snapshot } = fixture();
		await write('manifest.json', manifest);
		await write('111.json', snapshot);
		const pool = {
			connect: vi.fn(async () => {
				throw new Error('unexpected connection');
			}),
		};
		await expect(
			importExportDirectory(pool, directory, ids)
		).rejects.toThrow(error);
		expect(pool.connect).not.toHaveBeenCalled();
	}
);

it.each(['running', 'counts', 'discovery', 'flag', 'global failure'])(
	'does not open a connection if the inventory has a %s problem',
	async (problem) => {
		const { manifest, snapshot } = fixture();
		switch (problem) {
			case 'running':
				manifest.status = 'running';
				break;
			case 'counts':
				manifest.counts.exported++;
				break;
			case 'discovery':
				manifest.guildDiscoveryComplete = false;
				break;
			case 'flag':
				manifest.complete = false;
				break;
			case 'global failure':
				manifest.failures.push({});
				break;
		}
		await write('manifest.json', manifest);
		await write('111.json', snapshot);
		const pool = {
			connect: vi.fn(async () => {
				throw new Error('unexpected connection');
			}),
		};
		expect(await importExportDirectory(pool, directory)).toMatchObject({
			ok: false,
			guilds: [
				{ guildId: '111', status: 'blocked' },
				{ guildId: '222', status: 'no-hunt' },
			],
		});
		expect(
			await importExportDirectory(pool, directory, ['111'])
		).toMatchObject({
			ok: false,
			guilds: [{ guildId: '111', status: 'blocked' }],
		});
		expect(pool.connect).not.toHaveBeenCalled();
	}
);
