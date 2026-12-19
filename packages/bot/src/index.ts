import './register-env/index.js';
import { createConfiguredBot } from './configured-bot.js';
import { exposeBelleBotApi } from './api.js';
import { bootBot } from './startup.js';
import { botLog } from './bot-log.js';

const client = createConfiguredBot();

process.on('uncaughtException', (err) =>
	botLog('error', 'process.uncaught_exception', {}, err)
);

process.on('unhandledRejection', (reason) =>
	botLog('error', 'process.unhandled_rejection', {}, reason)
);

const { stop } = bootBot(client, exposeBelleBotApi);
process.once('SIGINT', () => void stop());
process.once('SIGTERM', () => void stop());
