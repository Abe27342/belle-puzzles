import { Pool } from 'pg';
import { importExportDirectory } from './import-directory.js';

const usage =
	'Usage: set BELLE_IMPORT_DATABASE_URL to an explicit PostgreSQL URL, then run pnpm migration:import <export-directory> [--guild <id>]...';
const args = process.argv.slice(2);
if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
	console.log(usage);
} else {
	let pool: Pool | undefined;
	try {
		const [directory, ...flags] = args;
		if (!directory || directory.startsWith('-')) throw new Error(usage);
		const guildIds: string[] = [];
		for (let i = 0; i < flags.length; i += 2) {
			if (flags[i] !== '--guild' || !/^\d+$/.test(flags[i + 1] ?? ''))
				throw new Error(usage);
			guildIds.push(flags[i + 1]);
		}
		const connectionString = process.env.BELLE_IMPORT_DATABASE_URL;
		const target =
			connectionString && URL.canParse(connectionString)
				? new URL(connectionString)
				: undefined;
		if (
			!target ||
			!['postgres:', 'postgresql:'].includes(target.protocol) ||
			!target.hostname ||
			target.pathname.length <= 1
		)
			throw new Error(
				'Set BELLE_IMPORT_DATABASE_URL to a PostgreSQL URL with a host and database name. No default destination is used.'
			);
		pool = new Pool({
			connectionString,
			max: 1,
			connectionTimeoutMillis: 10000,
		});
		const report = await importExportDirectory(
			pool,
			directory,
			guildIds.length ? guildIds : undefined
		);
		console.log(JSON.stringify(report, null, 2));
		if (!report.ok) process.exitCode = 1;
	} catch (error) {
		console.error(
			error instanceof Error ? error.message : 'Import failed.'
		);
		process.exitCode = 1;
	} finally {
		if (pool) await pool.end();
	}
}
