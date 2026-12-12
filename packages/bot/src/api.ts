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
		if (!userInfo?.id || typeof userInfo.id !== 'string')
			throw new Error('Discord returned a user without an ID.');
		await guild.members.fetch(userInfo.id);
		return guild.members.cache.has(userInfo.id) ? userInfo.id : undefined;
	} catch (error) {
		if (
			error.status === 401 ||
			error.status === 403 ||
			error.status === 404
		)
			return undefined;
		throw new HuntContextError(
			503,
			'Discord membership verification is unavailable.',
			{ cause: error }
		);
	}
}

/**
 * Returns the bearer token from the Authorization header, or sends a 401 if absent or malformed.
 *
 * @remarks
 * This only checks that a bearer token is present. It does not validate the token or authenticate the caller.
 */
function requireBearerToken(req: express.Request, res: express.Response) {
	res.set('Cache-Control', 'no-store');
	const token = /^Bearer ([^\s]+)$/i.exec(
		req.headers.authorization ?? ''
	)?.[1];
	if (!token)
		res.status(401).json({
			body: 'No auth or invalid bearer token provided',
		});
	return token;
}

function sendDiscoveryError(res: express.Response, error: unknown) {
	if (error instanceof DiscordDiscoveryError) {
		if (error.status === 429 && error.retryAfter)
			res.set('Retry-After', error.retryAfter);
		res.status(error.status).json({ body: error.message });
		return;
	}
	console.error('Failed to list Discord guilds.', error);
	res.status(503).json({ body: 'Discord guild discovery is unavailable.' });
}

function sendMetadataError(res: express.Response, error: unknown) {
	console.error('Failed to resolve hunt metadata.', error);
	res.status(error instanceof HuntContextError ? error.status : 503).json({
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
	const discovery = new GuildDiscovery((id) =>
		client.isGuildAllowed(id) ? client.guilds.cache.get(id) : undefined
	);
	app.use(
		cors({
			origin: [...allowedOrigins],
			exposedHeaders: ['Retry-After'],
		})
	);
	// See https://learn.microsoft.com/en-us/azure/container-apps/health-probes?tabs=arm-template
	app.get('/liveness', (_, res) => res.sendStatus(200));
	app.get(
		'/api/discord/userId/mutualGuilds',
		limits.ip,
		async (req, res, next) => {
			const token = requireBearerToken(req, res);
			if (!token) return;
			try {
				const principal = await discovery.identify(token);
				res.locals.discordUserId = principal.userId;
				res.locals.bearerToken = token;
				next();
			} catch (error) {
				sendDiscoveryError(res, error);
			}
		},
		limits.user,
		async (_req, res) => {
			try {
				const mutualGuilds = await discovery.getMutualGuilds(
					res.locals.bearerToken,
					res.locals.discordUserId
				);
				res.json({ mutualGuilds });
			} catch (error) {
				sendDiscoveryError(res, error);
			}
		}
	);
	app.get(
		'/guilds/:guildId/puzzlehunt',
		limits.ip,
		async (req, res, next) => {
			const token = requireBearerToken(req, res);
			if (!token) return;
			const guild = client.guilds.cache.get(req.params.guildId);
			if (!guild || !client.isGuildAllowed(guild.id)) {
				res.status(404).json({
					body: 'Puzzlehunt not found: no matching guild',
				});
				return;
			}
			try {
				const userId = await authorize(token, guild);
				if (!userId) {
					res.status(401).json({
						body: 'User does not have access to this resource.',
					});
					return;
				}
				res.locals.discordUserId = userId;
				res.locals.guild = guild;
				next();
			} catch (error) {
				sendMetadataError(res, error);
			}
		},
		limits.user,
		async (_req, res) => {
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
		}
	);
	const handleQuotaError: express.ErrorRequestHandler = (
		error,
		_req,
		res,
		next
	) => {
		if (error instanceof RequestQuotaError)
			res.status(429).json({ body: error.message });
		else next(error);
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
		() => console.log(`Belle-puzzle API listening on port ${port}.`)
	);
}
