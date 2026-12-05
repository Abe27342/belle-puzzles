import './register-env.js';
import { readServiceConfiguration, startPuzzlehuntService } from './host.js';

async function main(): Promise<void> {
	await startPuzzlehuntService(readServiceConfiguration(process.env));
}

void main().catch((error) => {
	console.error('Puzzlehunt service startup failed.', error);
	process.exitCode = 1;
});
