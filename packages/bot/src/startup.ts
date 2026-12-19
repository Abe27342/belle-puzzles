import type { Server } from 'node:http';
import type { BelleBotClient } from './client.js';
import { botLog } from './bot-log.js';

export function bootBot(
	client: BelleBotClient,
	listen: (client: BelleBotClient) => Server
) {
	let server: Server | undefined;
	let shutdown: Promise<void> | undefined;
	function stop(): Promise<void> {
		return (shutdown ??= (async () => {
			const httpClosed = server
				? new Promise<void>((resolve, reject) => {
						server.close((err) => (err ? reject(err) : resolve()));
				  })
				: Promise.resolve();
			const results = await Promise.allSettled([
				httpClosed,
				client.shutdown(),
			]);
			for (const [index, result] of results.entries()) {
				if (result.status === 'rejected') {
					botLog(
						'error',
						'bot.shutdown_failed',
						{ resource: index === 0 ? 'http' : 'client' },
						result.reason
					);
					process.exitCode = 1;
				}
			}
		})());
	}

	const started = (async () => {
		try {
			await client.postgresStartup;
			if (!shutdown) {
				server = listen(client);
			}
		} catch (error) {
			botLog(
				'error',
				'bot.startup_failed',
				{ host: 'standalone' },
				error
			);
			process.exitCode = 1;
			// Outside the client work queue: shutdown can safely drain startup.
			await stop();
		}
	})();
	return { started, stop };
}
