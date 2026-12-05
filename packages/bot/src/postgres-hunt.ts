import { Client, Pool } from 'pg';
import type { Guild } from 'discord.js';
import { HttpHuntDocumentClient } from '@belle-puzzles/puzzlehunt-model/http';
import type { HuntScope } from '@belle-puzzles/puzzlehunt-model/document';
import {
	PostgresPuzzlehuntStore,
	PostgresHuntChangeFeed,
	PostgresHuntIntegrationStore,
} from '@belle-puzzles/puzzlehunt-model/postgres';
import {
	postgresHuntForGuild,
	readPostgresHuntConfiguration,
	readPuzzlehuntServiceToken,
} from './postgres-hunt-config.js';
import { createDurableIntegrationWorker } from './sync/durableWorker.js';
import type { DurableIntegrationWorker } from './sync/durableWorker.js';

/**
 * Server-only HTTP document access and trusted durable-worker ownership.
 *
 * @remarks
 * Construct only after explicit opt-in validation; `DATABASE_URL` alone
 * must not create this backend. Ordinary commands use HTTP with the current
 * `PUZZLEHUNT_SERVICE_TOKEN` read per request and the `Service` authorization
 * scheme. Only the worker receives direct PostgreSQL stores.
 *
 * The bot starts the worker once on `clientReady`, independently of model-cache
 * or website access. Its guild loader fetches matching guild role/channel caches;
 * authorized inactive hunts are scanned as well as active ones. Both backends
 * retain Discord SDK retry defaults. Worker external-operation failures, including
 * unknown outcomes, retry with persisted backoff; unrecorded duplicate resources
 * or messages may result. The worker does not retry uncertain HTTP model writes.
 *
 * A dedicated LISTEN connection wakes the worker on commits, separate from its query pool.
 * Stop and settle the worker before closing the pool. The service owns schema initialization;
 * construction does not initialize schema or start worker scans.
 */
export interface PostgresHuntBackend {
	readonly guildIds: readonly string[];
	readonly documents: HttpHuntDocumentClient;
	readonly worker: Pick<
		DurableIntegrationWorker,
		'start' | 'reconcile' | 'stop'
	>;
	/** Called only after worker.stop(). */
	close(): Promise<void>;
}

/** Return no backend unless the environment explicitly opts in. */
export function createPostgresHuntBackend(
	environment: Readonly<Record<string, string | undefined>>,
	getGuild: (guildId: string) => Promise<Guild>,
	onError: (error: Error, scope?: HuntScope) => void
): PostgresHuntBackend | undefined {
	const config = readPostgresHuntConfiguration(environment);
	if (!config) return undefined;
	const pool = new Pool({
		connectionString: config.databaseUrl,
		max: 5,
		connectionTimeoutMillis: 10000,
	});
	pool.on('error', (error) => onError(error));
	const documents = new HttpHuntDocumentClient({
		baseUrl: config.serviceBaseUrl,
		authScheme: 'Service',
		getToken: () => readPuzzlehuntServiceToken(environment),
	});
	const worker = createDurableIntegrationWorker({
		createChangeFeed: (wake) =>
			new PostgresHuntChangeFeed(
				() =>
					new Client({
						connectionString: config.databaseUrl,
						connectionTimeoutMillis: 10000,
						keepAlive: true,
					}),
				(error) =>
					onError(
						error instanceof Error
							? error
							: new Error(String(error))
					),
				wake
			),
		documents: new PostgresPuzzlehuntStore(pool),
		integrations: new PostgresHuntIntegrationStore(pool),
		authorizedGuildIds: config.guildIds,
		getGuild: (guildId) => {
			if (!postgresHuntForGuild(config, guildId))
				throw new Error('Unauthorized worker guild.');
			return getGuild(guildId);
		},
		onError,
	});
	return {
		guildIds: config.guildIds,
		documents,
		worker,
		close: () => pool.end(),
	};
}
