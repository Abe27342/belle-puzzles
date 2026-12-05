import './register-env/index.js';
import { startCombinedHost } from './combined-host.js';

void startCombinedHost().catch((error) => {
	console.error('Combined host startup failed.', error);
	process.exitCode = 1;
});
