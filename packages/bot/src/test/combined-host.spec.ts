import { createServer } from 'node:net';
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
	if (typeof address !== 'object' || !address)
		throw new Error('Expected a TCP port.');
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
		POSTGRES_HUNT_GUILD_IDS: '42',
		PUZZLEHUNT_SERVICE_TOKEN: token,
		PUZZLEHUNT_ALLOWED_ORIGINS: browser,
	}))
		vi.stubEnv(key, value);
	const bot = createClient({
		baseClient: new MockDiscord().getClient(),
		token: 'mock',
		puzzlehuntProvider: { getPuzzlehunt: vi.fn() },
	});
	vi.mocked(createConfiguredBot).mockReturnValue(bot);
	return { origin, browser, token, bot };
}

it('serves metadata and authenticated SSE on one port, and keeps the service available while the bot drains', async () => {
	const { origin, browser, token, bot } = await fixture();
	const localFetch = globalThis.fetch;
	vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
		if (url === 'https://discord.com/api/v10/guilds/42')
			return Promise.resolve(Response.json({ id: '42' }));
		if (!url.startsWith(`${origin}/`))
			throw new Error('Unexpected network call');
		return localFetch(url, init);
	});
	let ready: () => void;
	bot.postgresStartup = new Promise((resolve) => {
		ready = resolve;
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
		vi.spyOn(bot, 'shutdown').mockImplementationOnce(async () => {
			expect((await fetch(`${origin}/liveness`)).status).toBe(503);
			expect((await fetch(`${origin}/puzzlehunt/liveness`)).status).toBe(
				200
			);
		});
		await (await starting).close();
		expect(await reader.read()).toMatchObject({ done: true });
		expect(poolEnd).toHaveBeenCalledOnce();
	} finally {
		ready();
		await (await starting).close();
	}
});

it('closes the shared listener and database if Discord startup fails', async () => {
	const { origin, bot } = await fixture();
	vi.mocked(createConfiguredBot).mockImplementationOnce(() => {
		bot.postgresStartup = Promise.reject(new Error('Discord login failed'));
		return bot;
	});
	const shutdown = vi.spyOn(bot, 'shutdown');
	await expect(startCombinedHost()).rejects.toThrow('Discord login failed');
	expect(shutdown).toHaveBeenCalledOnce();
	expect(poolEnd).toHaveBeenCalledOnce();
	await expect(fetch(`${origin}/puzzlehunt/liveness`)).rejects.toThrow();
});
