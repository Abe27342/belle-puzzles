import { createServer } from 'node:http';
import type { Express } from 'express';
import { Client, Pool } from 'pg';
import { PostgresPuzzlehuntStore } from '@belle-puzzles/puzzlehunt-model/postgres';
import { createPuzzlehuntApp } from './app.js';
import { createDiscordHuntAuthorizer } from './auth.js';
import type { PuzzlehuntServiceConfiguration } from './config.js';
import { PostgresHuntChangeFeed } from './changes.js';
import { startTelemetryLogging } from './telemetryLogging.js';
import { createRequestLimits, type RequestLimits } from './request-limits.js';
import { createServerLogger } from './server-log.js';

export { readServiceConfiguration } from './config.js';

const log = createServerLogger<{
	'db.pool.connection_failed': Record<string, never>;
	'db.change_feed.failed': Record<string, never>;
	'http.listening': { port: number };
	'http.server_failed': Record<string, never>;
	'host.stopping': Record<string, never>;
	'host.shutdown_failed': Record<string, never>;
	'host.shutdown_timeout': Record<string, never>;
}>('hunt-api');

export async function startPuzzlehuntService(
	config: PuzzlehuntServiceConfiguration,
	mount?: {
		app: Express;
		path: string;
		beforeClose: () => Promise<void>;
		requestLimits?: RequestLimits;
	}
) {
	const pool = new Pool({
		connectionString: config.databaseUrl,
		max: 5,
		connectionTimeoutMillis: 10000,
		statement_timeout: 15000,
	});
	pool.on('error', (error) =>
		log('error', 'db.pool.connection_failed', {}, error)
	);
	const reportFeedError = (error: unknown) =>
		log('error', 'db.change_feed.failed', {}, error);
	const changes = new PostgresHuntChangeFeed(
		() =>
			new Client({
				connectionString: config.databaseUrl,
				connectionTimeoutMillis: 10000,
				statement_timeout: 15000,
				keepAlive: true,
			}),
		reportFeedError
	);
	const { telemetry, shutdown: shutdownTelemetry } = startTelemetryLogging();
	const app = createPuzzlehuntApp({
		store: new PostgresPuzzlehuntStore(telemetry.observePool(pool)),
		telemetry,
		changes,
		authorize: createDiscordHuntAuthorizer(config),
		allowedOrigins: config.allowedOrigins,
		requestLimits: mount?.requestLimits ?? createRequestLimits(config),
	});
	const server = createServer(mount ? mount.app.use(mount.path, app) : app);
	server.headersTimeout = 10000;
	server.requestTimeout = 30000;
	try {
		// Schema application is explicit; never create or migrate a database at service startup.
		await pool.query('SELECT 1 FROM hunts, hunt_changes LIMIT 0');
		// Listener retries run independently of HTTP startup.
		void changes.start().catch(reportFeedError);
		await new Promise<void>((resolve, reject) => {
			server.once('error', reject);
			server.listen(config.port, config.host, () => {
				server.off('error', reject);
				resolve();
			});
		});
	} catch (error) {
		try {
			await changes.close();
		} finally {
			await pool.end().finally(shutdownTelemetry);
		}
		throw error;
	}
	let closing: Promise<void> | undefined;
	const close = () => (closing ??= shutdown());
	async function shutdown(): Promise<void> {
		log('info', 'host.stopping', {});
		const timeout = setTimeout(() => {
			log('error', 'host.shutdown_timeout', {});
			process.exit(1);
		}, 30000);
		timeout.unref();
		process.off('SIGINT', onSignal);
		process.off('SIGTERM', onSignal);
		// Keep HTTP available for the bot to settle writes, then end SSE before draining HTTP.
		try {
			await mount?.beforeClose();
		} finally {
			await changes
				.close()
				.finally(
					() =>
						new Promise<void>((resolve, reject) => {
							server.close((error) =>
								error ? reject(error) : resolve()
							);
						})
				)
				.finally(() => pool.end())
				.finally(shutdownTelemetry)
				.finally(() => clearTimeout(timeout));
		}
	}
	server.on('error', (error) => {
		log('error', 'http.server_failed', {}, error);
		process.exitCode = 1;
		void close().catch((shutdownError) => {
			log('error', 'host.shutdown_failed', {}, shutdownError);
		});
	});
	function onSignal() {
		void close().catch((error) => {
			log('error', 'host.shutdown_failed', {}, error);
			process.exitCode = 1;
		});
	}
	process.once('SIGINT', onSignal);
	process.once('SIGTERM', onSignal);
	const address = server.address();
	log('info', 'http.listening', {
		port:
			typeof address === 'object' && address ? address.port : config.port,
	});
	return { close };
}
