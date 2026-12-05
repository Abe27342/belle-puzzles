import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { HuntDatabasePool } from '@belle-puzzles/puzzlehunt-model/postgres';

/** Apply the schema in one transaction without creating or selecting a hunt. */
export async function initializePuzzlehuntDatabase(
	pool: HuntDatabasePool
): Promise<void> {
	const schema = await readFile(
		createRequire(import.meta.url).resolve(
			'@belle-puzzles/puzzlehunt-model/postgres/schema.sql'
		),
		'utf8'
	);
	const connection = await pool.connect();
	try {
		await connection.query('BEGIN');
		try {
			await connection.query(schema);
			await connection.query('COMMIT');
		} catch (error) {
			await connection.query('ROLLBACK');
			throw error;
		}
	} finally {
		connection.release();
	}
}
