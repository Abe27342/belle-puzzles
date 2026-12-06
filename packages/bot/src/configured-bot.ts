import { createClient, type BelleBotClient } from './client.js';
import { createPuzzlehuntProvider } from './puzzlehunt-provider.js';
import { createPostgresHuntBackend } from './postgres-hunt.js';
import { readPostgresHuntConfiguration } from './postgres-hunt-config.js';

export function createConfiguredBot(
	config = readPostgresHuntConfiguration(process.env)
): BelleBotClient {
	const postgresHunt =
		config &&
		createPostgresHuntBackend(
			process.env,
			config,
			() => [...client.guilds.cache.keys()].filter(client.isGuildAllowed),
			async (guildId) => {
				if (!client.isGuildAllowed(guildId))
					throw new Error('Unauthorized worker guild.');
				// Guilds intent maintains channel and role caches after clientReady.
				const guild = client.guilds.cache.get(guildId);
				if (!guild?.available)
					throw new Error('Worker guild is unavailable.');
				return guild;
			},
			(error, scope) =>
				console.error(
					'Durable integration worker failed.',
					scope,
					error
				)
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
