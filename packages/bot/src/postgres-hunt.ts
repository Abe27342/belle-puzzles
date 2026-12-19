import { Client, Pool } from 'pg';
import type { Guild } from 'discord.js';
import { botLog } from './bot-log.js';
import { HttpHuntDocumentClient } from '@belle-puzzles/puzzlehunt-model/http';
import type {
	HuntCollectionClient,
	HuntDocumentClient,
	HuntScope,
} from '@belle-puzzles/puzzlehunt-model/document';
import {
	PostgresPuzzlehuntStore,
	PostgresHuntChangeFeed,
	PostgresHuntIntegrationStore,
} from '@belle-puzzles/puzzlehunt-model/postgres';
import {
	type PostgresHuntConfiguration,
	readPuzzlehuntServiceToken,
} from './postgres-hunt-config.js';
import { createDurableIntegrationWorker } from './sync/durableWorker.js';
import type { DurableIntegrationWorker } from './sync/durableWorker.js';
import {
	createPuzzlehuntProvider,
	type IPuzzlehuntProvider,
} from './puzzlehunt-provider.js';

/**
 * Server-only HTTP document access and trusted durable-worker ownership.
 *
 * @remarks
 * Ordinary commands use HTTP with the current
 * `PUZZLEHUNT_SERVICE_TOKEN` read per request and the `Service` authorization
 * scheme. Only the worker receives direct PostgreSQL stores.
 *
 * The bot starts the worker once on `clientReady`, independently of model-cache
 * or website access. Its guild loader fetches matching guild role/channel caches;
 * authorized inactive hunts are scanned as well as active ones. The bot retains
 * Discord SDK retry defaults. Worker external-operation failures, including
 * unknown outcomes, retry with persisted backoff; unrecorded duplicate resources
 * or messages may result. The worker does not retry uncertain HTTP model writes.
 *
 * A dedicated LISTEN connection wakes the worker on commits, separate from its query pool.
 * Stop and settle the worker before closing the pool. The service owns schema initialization;
 * construction does not initialize schema or start worker scans.
 */
export interface PostgresHuntBackend {
	readonly documents: HuntDocumentClient & HuntCollectionClient;
	readonly worker: Pick<
		DurableIntegrationWorker,
		'start' | 'reconcile' | 'resync' | 'deleteHunt' | 'stop'
	>;
	/** Called only after worker.stop(). */
	close(): Promise<void>;
}

export function createPostgresHuntBackend(
	environment: Readonly<Record<string, string | undefined>>,
	config: PostgresHuntConfiguration,
	authorizedGuildIds: () => readonly string[],
	getGuild: (guildId: string) => Promise<Guild>,
	onError?: (error: Error, scope?: HuntScope) => void
): PostgresHuntBackend & { provider: IPuzzlehuntProvider } {
	const pool = new Pool({
		connectionString: config.databaseUrl,
		max: 5,
		connectionTimeoutMillis: 10000,
	});
	pool.on('error', (error) =>
		onError
			? onError(error)
			: botLog('error', 'db.pool.connection_failed', {}, error)
	);
	const documents = new HttpHuntDocumentClient({
		baseUrl: config.serviceBaseUrl,
		authScheme: 'Service',
		getToken: () => readPuzzlehuntServiceToken(environment),
	});
	const provider = createPuzzlehuntProvider(documents);
	const worker = createDurableIntegrationWorker({
		models: provider,
		createChangeFeed: (wake) =>
			new PostgresHuntChangeFeed(
				() =>
					new Client({
						connectionString: config.databaseUrl,
						connectionTimeoutMillis: 10000,
						keepAlive: true,
					}),
				onError
					? (error) =>
							onError(
								error instanceof Error
									? error
									: new Error(String(error))
							)
					: (error) =>
							botLog('warn', 'db.change_feed.failed', {}, error),
				wake,
				(guildId) => provider.invalidateActive(guildId)
			),
		documents: new PostgresPuzzlehuntStore(pool),
		integrations: new PostgresHuntIntegrationStore(pool),
		authorizedGuildIds,
		getGuild,
		onError,
	});
	return {
		documents,
		provider,
		worker,
		close: () => pool.end(),
	};
}
