import './register-env/index.js';
import { createClient } from './client.js';
import { createPuzzlehuntProvider } from './puzzlehunt-provider.js';
import { exposeBelleBotApi } from './api.js';
import { bootBot } from './startup.js';
import { createPostgresHuntBackend } from './postgres-hunt.js';

const postgresHunt = createPostgresHuntBackend(
	process.env,
	async (guildId) => {
		const guild = await client.guilds.fetch(guildId);
		await Promise.all([guild.roles.fetch(), guild.channels.fetch()]);
		return guild;
	},
	(error, scope) =>
		console.error('Durable integration worker failed.', scope, error)
);
const puzzlehuntProvider = createPuzzlehuntProvider(postgresHunt?.documents);
const client = createClient({
	token: process.env.DISCORD_TOKEN,
	puzzlehuntProvider,
	postgresHunt,
	allowList: process.env.GUILD_ALLOW_LIST?.split(',').map((id) => id.trim()),
	blockList: process.env.GUILD_BLOCK_LIST?.split(',').map((id) => id.trim()),
});

// Error Handling
process.on('uncaughtException', (err) => {
	console.log('Uncaught Exception: ' + err);
	console.log(err);
});

process.on('unhandledRejection', (reason, promise) => {
	console.log(
		'[FATAL] Possibly Unhandled Rejection at: Promise ',
		promise,
		' reason: ',
		(reason as any).message
	);
});

const { stop } = bootBot(client, exposeBelleBotApi);
process.once('SIGINT', () => void stop());
process.once('SIGTERM', () => void stop());
