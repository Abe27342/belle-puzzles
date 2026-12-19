import './register-env/index.js';
import { startCombinedHost } from './combined-host.js';
import { botLog } from './bot-log.js';

void startCombinedHost().catch((error) => {
	botLog('error', 'bot.startup_failed', { host: 'combined' }, error);
	process.exitCode = 1;
});
