import '../src/register-env.js';
import { Pool } from 'pg';
import { readServiceConfiguration } from '../src/config.js';
import { initializePuzzlehuntDatabase } from './initialize.js';

async function main(): Promise<void> {
	if (process.argv.length > 2) {
		throw new Error('Usage: pnpm init:puzzlehunt-service (no arguments)');
	}
	const config = readServiceConfiguration(process.env);
	const pool = new Pool({
		connectionString: config.databaseUrl,
		max: 1,
		connectionTimeoutMillis: 10000,
	});
	pool.on('error', (error) =>
		console.error('Idle PostgreSQL connection failed.', error)
	);
	try {
		await initializePuzzlehuntDatabase(pool);
		console.log('Initialized puzzlehunt database schema.');
	} finally {
		await pool.end();
	}
}

void main().catch((error) => {
	console.error('Puzzlehunt database initialization failed.', error);
	process.exitCode = 1;
});
