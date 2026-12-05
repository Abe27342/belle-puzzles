import './register-env/index.js';
import { createConfiguredBot } from './configured-bot.js';
import { exposeBelleBotApi } from './api.js';
import { bootBot } from './startup.js';

const client = createConfiguredBot();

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
