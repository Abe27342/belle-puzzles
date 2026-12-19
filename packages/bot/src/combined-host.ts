import express from 'express';
import {
	readServiceConfiguration,
	startPuzzlehuntService,
} from '@belle-puzzles/puzzlehunt-service/host';
import { createRequestLimits } from '@belle-puzzles/puzzlehunt-service/request-limits';
import { createBelleBotApi } from './api.js';
import { botLog } from './bot-log.js';
import type { BelleBotClient } from './client.js';
import { createConfiguredBot } from './configured-bot.js';
import {
	hostedServicePath,
	readPostgresHuntConfiguration,
} from './postgres-hunt-config.js';

export async function startCombinedHost() {
	const config = readServiceConfiguration({
		...process.env,
		PORT: process.env.PORT ?? '3000',
		VITE_BELLE_BOT_CLIENT_ID:
			process.env.VITE_BELLE_BOT_CLIENT_ID ?? process.env.CLIENT_ID,
	});
	if (!['0.0.0.0', '127.0.0.1'].includes(config.host)) {
		throw new Error(
			'The combined HOST must accept IPv4 loopback connections (0.0.0.0 or 127.0.0.1).'
		);
	}
	if (config.port === 0) {
		throw new Error('The combined host needs a fixed PORT.');
	}
	const postgres = readPostgresHuntConfiguration(process.env, config.port);

	const app = express();
	let client: BelleBotClient | undefined;
	let stopping = false;
	const requestLimits = createRequestLimits(config);
	const service = await startPuzzlehuntService(config, {
		requestLimits,
		app,
		path: hostedServicePath,
		beforeClose: async () => {
			stopping = true;
			await client?.shutdown();
		},
	});
	try {
		client = createConfiguredBot(postgres);
		let ready = false;
		app.use((_req, res, next) =>
			ready && !stopping ? next() : res.sendStatus(503)
		);
		app.use(
			createBelleBotApi(
				client,
				undefined,
				config.allowedOrigins,
				requestLimits
			)
		);
		await client.postgresStartup;
		ready = true;
		return service;
	} catch (error) {
		try {
			await service.close();
		} catch (cleanupError) {
			botLog('error', 'bot.startup_cleanup_failed', {}, cleanupError);
		}
		throw error;
	}
}
