import { afterAll, beforeAll } from 'vitest';
import type { Client } from 'discord.js';
import {
	PostgresHuntIntegrationStore,
	PostgresPuzzlehuntStore,
} from '@belle-puzzles/puzzlehunt-model/postgres';
import { startInProcessPostgres } from '@belle-puzzles/puzzlehunt-model/testing/pglite';
import { createClient, type BelleBotClient } from '../client.js';
import { getHuntContext } from '../puzzlehunt-context.js';
import { createPuzzlehuntProvider } from '../puzzlehunt-provider.js';
import { createDurableIntegrationWorker } from '../sync/durableWorker.js';
import { createGoogleSheet } from '../integrations/__mocks__/google.js';
import { MockDiscord, type ChannelData } from './mockDiscord.js';
import { runCommand } from './testUtils.js';

/** Reuse one in-memory database per suite, but create a fresh bot and hunt per scenario. */
export function usePostgresBotHunts() {
	let db: Awaited<ReturnType<typeof startInProcessPostgres>>;
	let current: BelleBotClient | undefined;
	beforeAll(async () => {
		db = await startInProcessPostgres();
	}, 30000);
	afterAll(async () => {
		try {
			await current?.shutdown();
		} finally {
			await db?.database.close();
		}
	});

	return async function createHunt() {
		await current?.shutdown();
		await db.database.exec('TRUNCATE hunts CASCADE');
		const discord = new MockDiscord();
		const guild = discord.getGuild();
		const documents = new PostgresPuzzlehuntStore(db.pool);
		const integrations = new PostgresHuntIntegrationStore(db.pool);
		const provider = createPuzzlehuntProvider(documents);
		const errors: Error[] = [];
		const worker = createDurableIntegrationWorker({
			models: provider,
			documents,
			integrations,
			authorizedGuildIds: () => [guild.id],
			getGuild: () => guild,
			createSheet: createGoogleSheet,
			// Run passes explicitly; real LISTEN/NOTIFY is covered by the native PostgreSQL suite.
			intervalMs: 2147483647,
			onError: (error) => errors.push(error),
		});
		const client = createClient({
			token: 'mock',
			baseClient: discord.getClient(),
			puzzlehuntProvider: provider,
			postgresHunt: { documents, worker, close: async () => {} },
		});
		current = client;
		client.emit('clientReady', client as Client<true>);
		await client.postgresStartup;
		await runCommand(
			'/create name: test-hunt folder_link: https://drive.google.com/drive/folders/mock-folder-id?usp=sharing',
			client,
			discord
		);
		const scope = await documents.readActive(guild.id);

		async function reconcile() {
			// This fixture has no SSE transport. Deliver website commits before jobs
			// and deliver worker associations afterward, just like live model refreshes.
			const model = await provider.getHuntModel(scope);
			for (let pass = 0; pass < 10; pass++) {
				await model.refresh(await documents.readRevision(scope));
				await worker.reconcile();
				if (errors.length) {
					throw new AggregateError(errors, 'Hunt worker failed.');
				}
				if (
					!(await integrations.dueJobs(scope, 1)).length &&
					!(await integrations.dueEvents(scope, 1)).length
				) {
					await model.refresh(await documents.readRevision(scope));
					await worker.reconcile();
					return;
				}
			}
			throw new Error('Hunt worker did not drain pending work.');
		}
		return {
			client,
			discord,
			documents,
			integrations,
			worker,
			reconcile,
			async getContext() {
				const context = await getHuntContext(client, guild);
				if (!context) {
					throw new Error(
						'Expected /create to publish a PostgreSQL hunt.'
					);
				}
				return context;
			},
			async run(command: string, source?: ChannelData) {
				const interaction = await runCommand(
					command,
					client,
					discord,
					source
				);
				await reconcile();
				return interaction;
			},
		};
	};
}
