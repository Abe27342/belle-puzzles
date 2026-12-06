import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import type {
	HuntDatabaseConnection,
	HuntDatabasePool,
} from '../../postgres/database.js';

/** PGlite has one connection. Lease it for whole transactions, not individual queries. */
export function singleConnectionPool(
	query: HuntDatabaseConnection['query']
): HuntDatabasePool {
	let tail = Promise.resolve();
	return {
		async connect() {
			const previous = tail;
			let release: () => void;
			tail = new Promise<void>((resolve) => (release = resolve));
			await previous;
			return { query, release };
		},
	};
}

export async function startInProcessPostgres() {
	const sql = await readFile(
		createRequire(import.meta.url).resolve(
			'@belle-puzzles/puzzlehunt-model/postgres/schema.sql'
		),
		'utf8'
	);
	const database = new PGlite();
	try {
		await database.exec(sql);
		return {
			database,
			pool: singleConnectionPool((text, values) =>
				database.query(text, values)
			),
		};
	} catch (error) {
		await database.close();
		throw error;
	}
}
