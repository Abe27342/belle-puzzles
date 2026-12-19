import { createServerLogger } from '@belle-puzzles/puzzlehunt-service/server-log';

type Empty = Record<string, never>;
type RoutingDecision = 'process' | 'ignore';

export const botLog = createServerLogger<{
	'bot.ready': Empty;
	'bot.startup_failed': { host: 'standalone' | 'combined' };
	'http.listening': { port: number };
	'http.discovery_failed': Empty;
	'db.pool.connection_failed': Empty;
	'db.change_feed.failed': Empty;
	'http.metadata_failed': { status: number };
	'discord.interaction_routed': {
		guildId: string;
		decision: RoutingDecision;
	};
	'discord.channel_update_routed': {
		guildId: string;
		decision: RoutingDecision;
		channelId?: string;
	};
}>('bot');
