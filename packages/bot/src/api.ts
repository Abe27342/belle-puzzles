import express from 'express';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { Routes, REST, type Guild } from 'discord.js';
import { BelleBotClient } from './client.js';
import {
	HuntContextError,
	resolveHuntDescriptor,
} from './puzzlehunt-context.js';

async function authorizeMember(token: string, guild: Guild): Promise<boolean> {
	const rest = new REST({ version: '10' }).setToken(token);
	try {
		const userInfo = (await rest.get(Routes.user(), {
			authPrefix: 'Bearer',
		})) as { id: string };
		await guild.members.fetch(userInfo.id);
		return guild.members.cache.has(userInfo.id);
	} catch (error) {
		if (
			error.status === 401 ||
			error.status === 403 ||
			error.status === 404
		)
			return false;
		throw new HuntContextError(
			503,
			'Discord membership verification is unavailable.',
			{ cause: error }
		);
	}
}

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
	authorize: (
		token: string,
		guild: Guild
	) => Promise<boolean> = authorizeMember,
	allowedOrigins: readonly string[] = [
		'https://localhost:9000',
		'http://localhost:9000',
		'https://purple-smoke-08a64b310.1.azurestaticapps.net',
		'https://belle-puzzles.com',
	]
): express.Express {
	const app = express();
	app.use(
		cors({
			origin: [...allowedOrigins],
			exposedHeaders: ['Retry-After'],
		})
	);
	// See https://learn.microsoft.com/en-us/azure/container-apps/health-probes?tabs=arm-template
	app.get('/liveness', (_, res) => res.sendStatus(200));
	const limitMetadata = rateLimit({
		windowMs: 60_000,
		limit: 120,
		standardHeaders: 'draft-8',
		legacyHeaders: false,
		message: { body: 'Too many metadata requests. Try again later.' },
	});
	app.get(
		'/api/discord/userId/mutualGuilds',
		limitMetadata,
		async (req, res) => {
			const token = requireBearerToken(req, res);
			if (!token) return;
			try {
				// With the guilds OAuth scope, Discord returns up to the user's maximum of 200 guilds.
				const response = await fetch(
					'https://discord.com/api/v10/users/@me/guilds?limit=200',
					{
						headers: { Authorization: `Bearer ${token}` },
						redirect: 'error',
						signal: AbortSignal.timeout(10000),
					}
				);
				if (!response.ok) {
					await response.body?.cancel();
					if (response.status === 401 || response.status === 403) {
						res.status(response.status).json({
							body: 'Discord did not authorize guild discovery.',
						});
						return;
					}
					if (response.status === 429) {
						const retryAfter = response.headers.get('Retry-After');
						if (retryAfter) res.set('Retry-After', retryAfter);
						res.status(429).json({
							body: 'Discord guild discovery is rate limited.',
						});
						return;
					}
					throw new Error(
						`Discord guild discovery returned HTTP ${response.status}.`
					);
				}
				const guilds: unknown = await response.json();
				if (
					!Array.isArray(guilds) ||
					!guilds.every((guild) => typeof guild?.id === 'string')
				)
					throw new Error('Discord returned an invalid guild list.');
				const mutualGuilds = guilds.flatMap(({ id }) => {
					const guild = client.guilds.cache.get(id);
					return guild && client.isGuildAllowed(id)
						? [{ id: guild.id, name: guild.name }]
						: [];
				});
				res.json({ mutualGuilds });
			} catch (error) {
				console.error('Failed to list Discord guilds.', error);
				res.status(503).json({
					body: 'Discord guild discovery is unavailable.',
				});
			}
		}
	);
	app.get('/guilds/:guildId/puzzlehunt', limitMetadata, async (req, res) => {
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
			if (!(await authorize(token, guild))) {
				res.status(401).json({
					body: 'User does not have access to this resource.',
				});
				return;
			}
			const descriptor = await resolveHuntDescriptor(client, guild);
			if (!descriptor) {
				res.status(404).json({
					body: 'No active PostgreSQL hunt exists for this guild.',
				});
				return;
			}
			res.status(200).json(descriptor);
		} catch (error) {
			console.error('Failed to resolve hunt metadata.', error);
			res.status(
				error instanceof HuntContextError ? error.status : 503
			).json({
				body:
					error instanceof HuntContextError
						? error.message
						: 'Puzzlehunt metadata is unavailable.',
			});
		}
	});
	return app;
}

export function exposeBelleBotApi(client: BelleBotClient) {
	const port = Number(process.env.PORT ?? 3000);
	return createBelleBotApi(client).listen(port, '127.0.0.1', () =>
		console.log(`Belle-puzzle API listening on port ${port}.`)
	);
}
