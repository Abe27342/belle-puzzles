import { createServerLogger } from '@belle-puzzles/puzzlehunt-service/server-log';
import type { AsyncWorkTypes } from './client.js';

type Empty = Record<string, never>;
type RoutingDecision = 'process' | 'ignore';

export const botLog = createServerLogger<{
	'bot.ready': Empty;
	'bot.startup_cleanup_failed': Empty;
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
	'bot.stopped': Empty;
	'bot.shutdown_failed': { resource: 'http' | 'client' };
	'process.uncaught_exception': Empty;
	'process.unhandled_rejection': Empty;
	'hunt.model_sync_failed': Empty;
	'hunt.write_uncertain': Empty;
	'discord.control_rejected': { reason: 'argument_count' | 'not_private' };
	'discord.work_failed': { source: AsyncWorkTypes };
	'discord.notification_failed': { source: AsyncWorkTypes };
	'discord.resync_failed': Empty;
}>('bot');
