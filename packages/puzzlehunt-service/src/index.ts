import './register-env.js';
import { readServiceConfiguration, startPuzzlehuntService } from './host.js';
import { createServerLogger } from './server-log.js';

const log = createServerLogger<{
	'host.startup_failed': Record<string, never>;
}>('hunt-api');

async function main(): Promise<void> {
	await startPuzzlehuntService(readServiceConfiguration(process.env));
}

void main().catch((error) => {
	log('error', 'host.startup_failed', {}, error);
	process.exitCode = 1;
});
