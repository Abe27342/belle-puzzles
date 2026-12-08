import { afterEach, expect, it, vi } from 'vitest';
import { GuildDiscovery } from '../guild-discovery.js';

const guildName = (id: string) => `Guild ${id}`;
const guild = (id: string) => ({ id, name: guildName(id) });

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it('expires identity and membership independently after lifetimeMs, not last access', async () => {
	const now = vi.spyOn(Date, 'now').mockReturnValue(0);
	const discord = vi.fn<typeof fetch>();
	vi.stubGlobal('fetch', discord);
	const discovery = new GuildDiscovery(guildName, { lifetimeMs: 100 });
	const calls = () =>
		discord.mock.calls.map(([url]) => String(url).split('/@me')[1]);

	discord
		.mockResolvedValueOnce(Response.json({ id: '1' }))
		.mockResolvedValueOnce(Response.json([{ id: '2' }]));
	expect(await discovery.getMutualGuilds('first')).toEqual([guild('2')]);
	expect(calls()).toEqual(['', '/guilds?limit=200']);
	discord.mockClear();
	now.mockReturnValue(99);
	expect(await discovery.getMutualGuilds('first')).toEqual([guild('2')]);
	expect(calls()).toEqual([]);
	discord.mockResolvedValueOnce(Response.json({ id: '1' }));
	expect(await discovery.getMutualGuilds('renewed')).toEqual([guild('2')]);
	expect(calls()).toEqual(['']);

	discord.mockClear();
	now.mockReturnValue(100);
	discord.mockResolvedValueOnce(Response.json([]));
	expect(await discovery.getMutualGuilds('renewed')).toEqual([]);
	expect(calls()).toEqual(['/guilds?limit=200']);
	discord.mockResolvedValueOnce(Response.json({ id: '1' }));
	expect(await discovery.getMutualGuilds('first')).toEqual([]);
	expect(calls()).toEqual(['/guilds?limit=200', '']);
});

it('evicts the least recently used token and user at the configured capacity', async () => {
	const discord = vi.fn<typeof fetch>(async (url, init) => {
		const id = new Headers(init?.headers).get('authorization')!.slice(7);
		return Response.json(String(url).endsWith('/@me') ? { id } : [{ id }]);
	});
	vi.stubGlobal('fetch', discord);
	const discovery = new GuildDiscovery(guildName, { capacity: 2 });
	await discovery.getMutualGuilds('1');
	await discovery.getMutualGuilds('2');
	await discovery.getMutualGuilds('1');
	await discovery.getMutualGuilds('3');
	discord.mockClear();
	expect(await discovery.getMutualGuilds('1')).toEqual([guild('1')]);
	expect(discord).not.toHaveBeenCalled();
	expect(await discovery.getMutualGuilds('2')).toEqual([guild('2')]);
	expect(discord).toHaveBeenCalledTimes(2);
});

it('retries a failed guild lookup instead of caching an empty or partial result', async () => {
	const discord = vi
		.fn<typeof fetch>()
		.mockResolvedValueOnce(Response.json({ id: '1' }))
		.mockResolvedValueOnce(
			new Response(null, { status: 429, headers: { 'Retry-After': '5' } })
		)
		.mockResolvedValueOnce(Response.json([{ id: '2' }, {}]))
		.mockResolvedValueOnce(Response.json([{ id: '3' }]));
	vi.stubGlobal('fetch', discord);
	const discovery = new GuildDiscovery(guildName);
	await expect(discovery.getMutualGuilds('token')).rejects.toMatchObject({
		status: 429,
		retryAfter: '5',
	});
	await expect(discovery.getMutualGuilds('token')).rejects.toThrow(
		'without an ID'
	);
	expect(await discovery.getMutualGuilds('token')).toEqual([guild('3')]);
});
