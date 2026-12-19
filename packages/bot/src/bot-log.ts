import { createServerLogger } from '@belle-puzzles/puzzlehunt-service/server-log';

type Empty = Record<string, never>;

export const botLog = createServerLogger<{
	'bot.ready': Empty;
	'bot.startup_failed': { host: 'standalone' | 'combined' };
	'http.listening': { port: number };
	'http.discovery_failed': Empty;
	'http.metadata_failed': { status: number };
}>('bot');
