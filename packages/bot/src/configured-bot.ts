import { createClient, type BelleBotClient } from './client.js';
import { createPuzzlehuntProvider } from './puzzlehunt-provider.js';
import { createPostgresHuntBackend } from './postgres-hunt.js';
import type { PostgresHuntConfiguration } from './postgres-hunt-config.js';

export function createConfiguredBot(
	config?: PostgresHuntConfiguration
): BelleBotClient {
	const postgresHunt = createPostgresHuntBackend(
		process.env,
		async (guildId) => {
			const guild = await client.guilds.fetch(guildId);
			await Promise.all([guild.roles.fetch(), guild.channels.fetch()]);
			return guild;
		},
		(error, scope) =>
			console.error('Durable integration worker failed.', scope, error),
		config
	);
	const client = createClient({
		token: process.env.DISCORD_TOKEN,
		puzzlehuntProvider: createPuzzlehuntProvider(postgresHunt?.documents),
		postgresHunt,
		allowList: process.env.GUILD_ALLOW_LIST?.split(',').map((id) =>
			id.trim()
		),
		blockList: process.env.GUILD_BLOCK_LIST?.split(',').map((id) =>
			id.trim()
		),
	});
	return client;
}
