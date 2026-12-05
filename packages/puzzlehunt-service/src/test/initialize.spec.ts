import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HuntDatabasePool } from '@belle-puzzles/puzzlehunt-model/postgres';
import { initializePuzzlehuntDatabase } from '../../scripts/initialize.js';

let database: PGlite;
beforeEach(() => {
	database = new PGlite();
});
afterEach(async () => {
	await database.close();
});

function fixture() {
	const connection = {
		async query<Row extends Record<string, unknown>>(
			text: string,
			values?: unknown[]
		) {
			// PGlite uses a separate batch API for the schema's multiple statements.
			if (text.includes('CREATE TABLE')) {
				await database.exec(text);
				return { rows: [] };
			}
			return database.query<Row>(text, values);
		},
		release: vi.fn(),
	};
	const pool = {
		connect: vi.fn(async () => connection),
	} satisfies HuntDatabasePool;
	return { connection, pool };
}

describe('Puzzlehunt database initialization', { timeout: 10000 }, () => {
	it('creates the schema without seeding a hunt or an active selection', async () => {
		const { pool, connection } = fixture();
		await initializePuzzlehuntDatabase(pool);

		expect((await database.query('SELECT * FROM hunts')).rows).toEqual([]);
		expect(
			(await database.query('SELECT * FROM active_hunts')).rows
		).toEqual([]);
		expect(connection.release).toHaveBeenCalledOnce();
	});

	it('rejects reinitialization without changing existing hunts or selection', async () => {
		const { pool } = fixture();
		await initializePuzzlehuntDatabase(pool);
		const huntId = '00000000-0000-4000-8000-000000000001';
		await database.query(
			'INSERT INTO hunts (id, guild_id, name, schema_version) VALUES ($1, $2, $3, 1)',
			[huntId, '123', 'Existing hunt']
		);
		await database.query(
			'INSERT INTO active_hunts (guild_id, hunt_id) VALUES ($1, $2)',
			['123', huntId]
		);
		const before = (await database.query('SELECT * FROM hunts')).rows;

		await expect(initializePuzzlehuntDatabase(pool)).rejects.toThrow(
			'already exists'
		);
		expect((await database.query('SELECT * FROM hunts')).rows).toEqual(
			before
		);
		expect(
			(await database.query('SELECT * FROM active_hunts')).rows
		).toEqual([{ guild_id: '123', hunt_id: huntId }]);
	});

	it('rolls back earlier DDL if a later table already exists', async () => {
		const { pool, connection } = fixture();
		await database.exec(`
			CREATE TABLE active_hunts (marker text);
			INSERT INTO active_hunts VALUES ('keep');
		`);

		await expect(initializePuzzlehuntDatabase(pool)).rejects.toThrow(
			'already exists'
		);
		expect(connection.release).toHaveBeenCalledOnce();
		expect(
			(
				await database.query(
					`SELECT table_name FROM information_schema.tables
					 WHERE table_schema = 'public'`
				)
			).rows
		).toEqual([{ table_name: 'active_hunts' }]);
		expect(
			(await database.query('SELECT * FROM active_hunts')).rows
		).toEqual([{ marker: 'keep' }]);
	});
});
