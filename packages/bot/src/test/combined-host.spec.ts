import { createServer } from 'node:net';
import type { Client } from 'discord.js';
import { HttpHuntDocumentClient } from '@belle-puzzles/puzzlehunt-model/http';
import { afterEach, expect, it, vi } from 'vitest';
import { startCombinedHost } from '../combined-host.js';
import { createConfiguredBot } from '../configured-bot.js';
import { createClient } from '../client.js';
import { MockDiscord } from './mockDiscord.js';

vi.mock('../register-env/index.js', () => ({}));
vi.mock('../configured-bot.js', () => ({ createConfiguredBot: vi.fn() }));
const poolEnd = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('pg', () => ({
	Pool: class {
		on() {}
		async query() {}
		async connect() {
			return {
				query: async () => ({ rows: [{ revision: '7' }] }),
				release() {},
			};
		}
		end = poolEnd;
	},
	Client: class {
		on() {}
		async connect() {}
		async query() {}
		async end() {}
	},
}));

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

async function fixture() {
	const probe = createServer();
	await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
	const address = probe.address();
	if (typeof address !== 'object' || !address) {
		throw new Error('Expected a TCP port.');
	}
	await new Promise<void>((resolve) => probe.close(() => resolve()));
	const origin = `http://127.0.0.1:${address.port}`;
	const browser = 'https://test.example';
	const token = 't'.repeat(32);
	for (const [key, value] of Object.entries({
		PORT: String(address.port),
		HOST: '127.0.0.1',
		CLIENT_ID: '123',
		VITE_BELLE_BOT_CLIENT_ID: '123',
		DISCORD_TOKEN: 'mock',
		DATABASE_URL: 'postgres://127.0.0.1:1/test',
		GUILD_ALLOW_LIST: '42',
		GUILD_BLOCK_LIST: '',
		PUZZLEHUNT_SERVICE_TOKEN: token,
		PUZZLEHUNT_ALLOWED_ORIGINS: browser,
	})) {
		vi.stubEnv(key, value);
	}
	const baseClient = new MockDiscord().getClient();
	baseClient.user.id = process.env.CLIENT_ID;
	let failLogin: (error: Error) => void;
	const login = new Promise<string>((resolve, reject) => {
		baseClient.once('clientReady', () => resolve('mock'));
		failLogin = reject;
	});
	baseClient.login = () => login;
	const bot = createClient({
		baseClient,
		token: 'mock',
		puzzlehuntProvider: {
			getPuzzlehunt: vi.fn(),
			getActivePuzzlehunt: vi.fn(),
			invalidateActive: vi.fn(),
		},
		postgresHunt: {
			documents: new HttpHuntDocumentClient({
				baseUrl: `${origin}/puzzlehunt`,
				getToken: () => token,
			}),
			worker: {
				start: vi.fn(),
				stop: vi.fn(),
				reconcile: vi.fn(),
				resync: vi.fn(),
				deleteHunt: vi.fn(),
			},
			close: vi.fn(),
		},
	});
	vi.mocked(createConfiguredBot).mockReturnValue(bot);
	const ready = () => bot.emit('clientReady', bot as Client<true>);
	return { origin, browser, token, bot, ready, failLogin };
}

it('serves metadata and authenticated SSE on one port, and keeps the service available while the bot drains', async () => {
	const { origin, browser, token, bot, ready } = await fixture();
	const localFetch = globalThis.fetch;
	vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
		if (url === 'https://discord.com/api/v10/guilds/42') {
			return Promise.resolve(Response.json({ id: '42' }));
		}
		if (!url.startsWith(`${origin}/`)) {
			throw new Error('Unexpected network call');
		}
		return localFetch(url, init);
	});
	const starting = startCombinedHost();
	try {
		await vi.waitFor(() =>
			expect(createConfiguredBot).toHaveBeenCalledOnce()
		);
		expect((await fetch(`${origin}/liveness`)).status).toBe(503);
		expect((await fetch(`${origin}/puzzlehunt/liveness`)).status).toBe(200);
		ready();
		await starting;
		expect((await fetch(`${origin}/liveness`)).status).toBe(200);
		const metadata = await fetch(`${origin}/guilds/42/puzzlehunt`, {
			headers: { Origin: browser },
		});
		expect(metadata.status).toBe(401);
		expect(metadata.headers.get('Access-Control-Allow-Origin')).toBe(
			browser
		);
		const changes = await fetch(
			`${origin}/puzzlehunt/guilds/42/hunts/00000000-0000-4000-8000-000000000001/changes`,
			{
				headers: { Authorization: `Service ${token}`, Origin: browser },
			}
		);
		expect(changes.headers.get('Content-Type')).toContain(
			'text/event-stream'
		);
		expect(changes.headers.get('Access-Control-Allow-Origin')).toBe(
			browser
		);
		const reader = changes.body.getReader();
		expect(new TextDecoder().decode((await reader.read()).value)).toContain(
			'"revision":7'
		);
		const shutdown = bot.shutdown;
		vi.spyOn(bot, 'shutdown').mockImplementationOnce(async () => {
			expect((await fetch(`${origin}/liveness`)).status).toBe(503);
			expect((await fetch(`${origin}/puzzlehunt/liveness`)).status).toBe(
				200
			);
			await shutdown();
		});
		await (await starting).close();
		expect(await reader.read()).toMatchObject({ done: true });
		expect(poolEnd).toHaveBeenCalledOnce();
	} finally {
		ready();
		await (await starting).close();
	}
});

it('shares the configured IP and user quotas across bot metadata and document routes', async () => {
	const { origin, token, bot, ready } = await fixture();
	vi.stubEnv('PUZZLEHUNT_USER_REQUESTS_PER_MINUTE', '1');
	vi.stubEnv('PUZZLEHUNT_IP_REQUESTS_PER_MINUTE', '4');
	const request = globalThis.fetch;
	const discord = vi.fn(async (url: string, init?: RequestInit) => {
		if (url === 'https://discord.com/api/v10/oauth2/@me') {
			return Response.json({
				application: { id: '123' },
				user: { id: '456' },
			});
		}
		if (url === 'https://discord.com/api/v10/users/@me') {
			const bearer = new Headers(init?.headers).get('Authorization');
			return Response.json({
				id: bearer === 'Bearer bob' ? '789' : '456',
			});
		}
		if (url.startsWith('https://discord.com/api/v10/users/@me/guilds?')) {
			return Response.json([{ id: '42' }]);
		}
		throw new Error('Unexpected network call');
	});
	vi.stubGlobal('fetch', discord);
	vi.mocked(createConfiguredBot).mockImplementationOnce(() => {
		queueMicrotask(ready);
		return bot;
	});
	const service = await startCombinedHost();
	try {
		const listHunts = () =>
			request(`${origin}/puzzlehunt/guilds/42/hunts`, {
				headers: { Authorization: 'Bearer test-user-token' },
			});
		const hunts = `${origin}/puzzlehunt/guilds/42/hunts`;
		const mutual = `${origin}/api/discord/userId/mutualGuilds`;
		const get = (url: string, authorization: string) =>
			request(url, { headers: { Authorization: authorization } });
		const trusted = await get(hunts, `Service ${token}`);
		expect(trusted.status).toBe(200);
		expect(trusted.headers.has('RateLimit')).toBe(false);
		expect((await get(hunts, 'Service invalid')).status).toBe(401);
		expect((await listHunts()).status).toBe(200);
		expect((await get(mutual, 'Bearer rotated')).status).toBe(429);
		expect((await get(mutual, 'Bearer bob')).status).toBe(200);
		discord.mockClear();
		const overIp = await request(hunts, {
			headers: {
				Authorization: 'Bearer new',
				'X-Forwarded-For': '192.0.2.1',
			},
		});
		expect(overIp.status).toBe(429);
		expect(Number(overIp.headers.get('Retry-After'))).toBeGreaterThan(0);
		expect((await get(hunts, 'Service invalid')).status).toBe(429);
		expect((await get(hunts, `Service ${token}`)).status).toBe(200);
		expect((await request(`${origin}/liveness`)).status).toBe(200);
		expect((await request(`${origin}/puzzlehunt/liveness`)).status).toBe(
			200
		);
		expect(discord).not.toHaveBeenCalled();
	} finally {
		await service.close();
	}
});

it('closes the shared listener and database if Discord startup fails', async () => {
	const { origin, bot, failLogin } = await fixture();
	vi.mocked(createConfiguredBot).mockImplementationOnce(() => {
		failLogin(new Error('Discord login failed'));
		return bot;
	});
	const shutdown = vi.spyOn(bot, 'shutdown');
	await expect(startCombinedHost()).rejects.toThrow('Discord login failed');
	expect(shutdown).toHaveBeenCalledOnce();
	expect(poolEnd).toHaveBeenCalledOnce();
	await expect(fetch(`${origin}/puzzlehunt/liveness`)).rejects.toThrow();
});

it('preserves the startup failure when shutdown drains the rejected worker startup', async () => {
	const { bot, ready } = await fixture();
	const error = new Error('worker start failed');
	vi.mocked(bot.postgresHunt.worker.start).mockRejectedValueOnce(error);
	vi.mocked(createConfiguredBot).mockImplementationOnce(() => {
		queueMicrotask(ready);
		return bot;
	});
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	try {
		await expect(startCombinedHost()).rejects.toBe(error);
		expect(poolEnd).toHaveBeenCalledOnce();
	} finally {
		log.mockRestore();
	}
});

it('reports a separate cleanup failure without replacing the startup exception', async () => {
	const { bot, failLogin } = await fixture();
	const startupError = new Error('login failed');
	vi.mocked(createConfiguredBot).mockImplementationOnce(() => {
		failLogin(startupError);
		return bot;
	});
	poolEnd.mockRejectedValueOnce(
		Object.assign(new Error('pool close failed'), { code: 'ECONNRESET' })
	);
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	try {
		await expect(startCombinedHost()).rejects.toBe(startupError);
		expect(log).toHaveBeenCalledWith(
			expect.stringContaining('"event":"bot.startup_cleanup_failed"')
		);
		expect(log).toHaveBeenCalledWith(
			expect.stringContaining('"code":"ECONNRESET"')
		);
	} finally {
		log.mockRestore();
	}
});

it('lists only guilds shared with the caller and served by this bot', async () => {
	const { origin, browser, bot, ready } = await fixture();
	const [guild] = bot.guilds.cache.values();
	const allow = vi.spyOn(bot, 'isGuildAllowed').mockReturnValue(true);
	const request = globalThis.fetch;
	const discord = vi.fn<typeof fetch>();
	vi.stubGlobal('fetch', discord);
	const url = `${origin}/api/discord/userId/mutualGuilds`;
	const get = (token = 'user-token') =>
		request(url, {
			headers: {
				Authorization: `Bearer ${token}`,
				Origin: browser,
			},
		});
	const starting = startCombinedHost();
	try {
		await vi.waitFor(() =>
			expect(createConfiguredBot).toHaveBeenCalledOnce()
		);
		ready();
		await starting;
		expect((await request(url)).status).toBe(401);
		expect(discord).not.toHaveBeenCalled();
		discord.mockImplementation(async (url) =>
			Response.json(
				String(url).endsWith('/@me')
					? { id: 'user' }
					: [{ id: 'user-only' }, { id: guild.id }]
			)
		);
		const result = await get();
		expect(result.status).toBe(200);
		expect(result.headers.get('Access-Control-Allow-Origin')).toBe(browser);
		expect(result.headers.get('Cache-Control')).toBe('no-store');
		expect(await result.json()).toEqual({
			mutualGuilds: [
				{ id: guild.id, name: guild.name, icon: guild.icon },
			],
		});
		expect(discord).toHaveBeenCalledWith(
			'https://discord.com/api/v10/users/@me/guilds?limit=200',
			expect.objectContaining({
				headers: { Authorization: 'Bearer user-token' },
				redirect: 'error',
			})
		);
		expect(discord).toHaveBeenCalledTimes(2);
		allow.mockReturnValue(false);
		expect(await (await get()).json()).toEqual({ mutualGuilds: [] });
		allow.mockReturnValue(true);
		bot.guilds.cache.delete(guild.id);
		expect(await (await get()).json()).toEqual({ mutualGuilds: [] });
		bot.guilds.cache.set(guild.id, guild);
		expect(await (await get()).json()).toEqual({
			mutualGuilds: [
				{ id: guild.id, name: guild.name, icon: guild.icon },
			],
		});
		expect(discord).toHaveBeenCalledTimes(2);
		discord
			.mockResolvedValueOnce(Response.json({ id: 'another-user' }))
			.mockResolvedValueOnce(Response.json([]));
		// A client-provided ID is not evidence of membership.
		expect(
			await (
				await request(`${url}?guildIds=${guild.id}`, {
					headers: { Authorization: 'Bearer another-user-token' },
				})
			).json()
		).toEqual({ mutualGuilds: [] });
		for (const [upstream, expected, message] of [
			[401, 401, 'User is unauthenticated.'],
			[403, 403, 'User is not authorized to list mutual servers.'],
			[429, 429, 'Too many requests. Try again later.'],
			[500, 503, 'Discord guild discovery is unavailable.'],
		] as const) {
			discord.mockResolvedValueOnce(
				new Response(null, {
					status: upstream,
					headers: { 'Retry-After': '5' },
				})
			);
			const result = await get('rejected-token');
			expect(result.status).toBe(expected);
			expect(await result.json()).toEqual({ body: message });
			if (upstream === 429) {
				expect(result.headers.get('Retry-After')).toBe('5');
				expect(
					result.headers.get('Access-Control-Expose-Headers')
				).toContain('Retry-After');
			}
		}
	} finally {
		ready();
		await (await starting).close();
	}
});
