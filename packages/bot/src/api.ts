import express from 'express';
import cors from 'cors';
import {
	createRequestLimits,
	readRequestLimitConfiguration,
	RequestQuotaError,
	type RequestLimits,
} from '@belle-puzzles/puzzlehunt-service/request-limits';
import { Routes, REST, type Guild } from 'discord.js';
import { BelleBotClient } from './client.js';
import { botLog } from './bot-log.js';
import { DiscordDiscoveryError, GuildDiscovery } from './guild-discovery.js';
import {
	HuntContextError,
	resolveHuntDescriptor,
} from './puzzlehunt-context.js';

async function authorizeMember(
	token: string,
	guild: Guild
): Promise<string | undefined> {
	const rest = new REST({ version: '10' }).setToken(token);
	try {
		const userInfo = (await rest.get(Routes.user(), {
			authPrefix: 'Bearer',
		})) as { id: string };
		if (!userInfo?.id || typeof userInfo.id !== 'string') {
			throw new Error('Discord returned a user without an ID.');
		}
		await guild.members.fetch(userInfo.id);
		return guild.members.cache.has(userInfo.id) ? userInfo.id : undefined;
	} catch (error) {
		if (
			error.status === 401 ||
			error.status === 403 ||
			error.status === 404
		) {
			return undefined;
		}
		throw new HuntContextError(
			503,
			'Discord membership verification is unavailable.',
			{ cause: error }
		);
	}
}

/** Parse the credential; the route's authorization policy must still verify it. */
const requireBearerToken: express.RequestHandler = (req, res, next) => {
	res.set('Cache-Control', 'no-store');
	const token = /^Bearer ([^\s]+)$/i.exec(
		req.headers.authorization ?? ''
	)?.[1];
	if (!token) {
		res.status(401).json({
			body: 'No auth or invalid bearer token provided',
		});
		return;
	}
	res.locals.bearerToken = token;
	next();
};

function authorizeAndIdentify(
	verify: (
		token: string,
		res: express.Response
	) => Promise<string | undefined>,
	sendError: (res: express.Response, error: unknown) => void
): express.RequestHandler {
	return async function authorizeUser(_req, res, next) {
		try {
			const userId = await verify(res.locals.bearerToken, res);
			if (!userId) {
				res.status(401).json({
					body: 'User does not have access to this resource.',
				});
				return;
			}
			res.locals.huntPrincipal = { kind: 'user', userId };
		} catch (error) {
			sendError(res, error);
			return;
		}
		next();
	};
}

function sendDiscoveryError(res: express.Response, error: unknown) {
	if (error instanceof DiscordDiscoveryError) {
		if (error.status === 429 && error.retryAfter) {
			res.set('Retry-After', error.retryAfter);
		}
		res.status(error.status).json({ body: error.message });
		return;
	}
	botLog('error', 'http.discovery_failed', {}, error);
	res.status(503).json({ body: 'Discord guild discovery is unavailable.' });
}

function sendMetadataError(res: express.Response, error: unknown) {
	const status = error instanceof HuntContextError ? error.status : 503;
	botLog('error', 'http.metadata_failed', { status }, error);
	res.status(status).json({
		body:
			error instanceof HuntContextError
				? error.message
				: 'Puzzlehunt metadata is unavailable.',
	});
}

/**
 * Constructs the bot API without opening a listener.
 *
 * @remarks
 * `GET /api/discord/userId/mutualGuilds` lists guilds that the Discord bearer
 * can access and that this bot serves. It does not open any hunt documents.
 * `GET /guilds/:guildId/puzzlehunt` requires a Discord bearer token, guild membership,
 * and the bot's guild allow list before contacting the
 * puzzlehunt provider. Successful polls keep the active model warm but return only
 * its public descriptor, never the live context.
 * JSON errors distinguish unauthorized access (401), missing/out-of-scope guilds or
 * active hunts (404), invalid/incomplete setup (409),
 * rate limiting (429), and service or membership-verification failures (503).
 */
export function createBelleBotApi(
	client: BelleBotClient,
	authorize: typeof authorizeMember = authorizeMember,
	allowedOrigins: readonly string[] = [
		'https://localhost:9000',
		'http://localhost:9000',
		'https://purple-smoke-08a64b310.1.azurestaticapps.net',
		'https://belle-puzzles.com',
	],
	limits: RequestLimits = createRequestLimits()
): express.Express {
	const app = express();
	const getServedGuild = (id: string) =>
		client.isGuildAllowed(id) ? client.guilds.cache.get(id) : undefined;
	const discovery = new GuildDiscovery(getServedGuild);
	app.use(
		cors({
			origin: [...allowedOrigins],
			exposedHeaders: ['Retry-After'],
		})
	);
	const requireServedGuild: express.RequestHandler = (req, res, next) => {
		const guild = getServedGuild(req.params.guildId);
		if (!guild) {
			res.status(404).json({
				body: 'Puzzlehunt not found: no matching guild',
			});
			return;
		}
		res.locals.guild = guild;
		next();
	};
	const identifyDiscoveryUser = authorizeAndIdentify(
		async (token) => (await discovery.identify(token)).userId,
		sendDiscoveryError
	);
	const requireGuildMembership = authorizeAndIdentify(
		(token, res) => authorize(token, res.locals.guild),
		sendMetadataError
	);
	const listMutualGuilds: express.RequestHandler = async (_req, res) => {
		try {
			const mutualGuilds = await discovery.getMutualGuilds(
				res.locals.bearerToken,
				res.locals.huntPrincipal.userId
			);
			res.json({ mutualGuilds });
		} catch (error) {
			sendDiscoveryError(res, error);
		}
	};
	const readHuntMetadata: express.RequestHandler = async (_req, res) => {
		try {
			const descriptor = await resolveHuntDescriptor(
				client,
				res.locals.guild
			);
			if (!descriptor) {
				res.status(404).json({
					body: 'No active PostgreSQL hunt exists for this guild.',
				});
				return;
			}
			res.status(200).json(descriptor);
		} catch (error) {
			sendMetadataError(res, error);
		}
	};

	const authenticated = (...checks: express.RequestHandler[]) => [
		limits.ip,
		requireBearerToken,
		...checks,
		limits.user,
	];
	app.get('/liveness', (_, res) => res.sendStatus(200));
	app.get(
		'/api/discord/userId/mutualGuilds',
		authenticated(identifyDiscoveryUser),
		listMutualGuilds
	);
	app.get(
		'/guilds/:guildId/puzzlehunt',
		authenticated(requireServedGuild, requireGuildMembership),
		readHuntMetadata
	);
	const handleQuotaError: express.ErrorRequestHandler = (
		error,
		_req,
		res,
		next
	) => {
		if (error instanceof RequestQuotaError) {
			res.status(429).json({ body: error.message });
		} else {
			next(error);
		}
	};
	app.use(handleQuotaError);
	return app;
}

export function exposeBelleBotApi(client: BelleBotClient) {
	const port = Number(process.env.PORT ?? 3000);
	const limits = createRequestLimits(
		readRequestLimitConfiguration(process.env)
	);
	return createBelleBotApi(client, undefined, undefined, limits).listen(
		port,
		'127.0.0.1',
		() => botLog('info', 'http.listening', { port })
	);
}
