import { afterEach, expect, it, vi } from 'vitest';
import { GuildDiscovery } from '../guild-discovery.js';

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it('expires identity and membership independently one hour after lookup, not last access', async () => {
	const now = vi.spyOn(Date, 'now').mockReturnValue(0);
	const discord = vi.fn<typeof fetch>();
	vi.stubGlobal('fetch', discord);
	const discovery = new GuildDiscovery();
	const calls = () =>
		discord.mock.calls.map(([url]) => String(url).split('/@me')[1]);

	discord
		.mockResolvedValueOnce(Response.json({ id: '1' }))
		.mockResolvedValueOnce(Response.json([{ id: '2' }]));
	expect(await discovery.userGuildIds('first')).toEqual(['2']);
	expect(calls()).toEqual(['', '/guilds?limit=200']);
	discord.mockClear();
	now.mockReturnValue(3_599_999);
	expect(await discovery.userGuildIds('first')).toEqual(['2']);
	expect(calls()).toEqual([]);
	discord.mockResolvedValueOnce(Response.json({ id: '1' }));
	expect(await discovery.userGuildIds('renewed')).toEqual(['2']);
	expect(calls()).toEqual(['']);

	discord.mockClear();
	now.mockReturnValue(3_600_000);
	discord.mockResolvedValueOnce(Response.json([]));
	expect(await discovery.userGuildIds('renewed')).toEqual([]);
	expect(calls()).toEqual(['/guilds?limit=200']);
	discord.mockResolvedValueOnce(Response.json({ id: '1' }));
	expect(await discovery.userGuildIds('first')).toEqual([]);
	expect(calls()).toEqual(['/guilds?limit=200', '']);
});

it('evicts the least recently used token and user after 1,000 entries', async () => {
	const discord = vi.fn<typeof fetch>(async (url, init) => {
		const id = new Headers(init?.headers).get('authorization')!.slice(7);
		return Response.json(String(url).endsWith('/@me') ? { id } : [{ id }]);
	});
	vi.stubGlobal('fetch', discord);
	const discovery = new GuildDiscovery();
	for (let i = 1; i <= 1000; i++) await discovery.userGuildIds(String(i));
	await discovery.userGuildIds('1');
	await discovery.userGuildIds('1001');
	discord.mockClear();
	expect(await discovery.userGuildIds('1')).toEqual(['1']);
	expect(discord).not.toHaveBeenCalled();
	expect(await discovery.userGuildIds('2')).toEqual(['2']);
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
	const discovery = new GuildDiscovery();
	await expect(discovery.userGuildIds('token')).rejects.toMatchObject({
		status: 429,
		retryAfter: '5',
	});
	await expect(discovery.userGuildIds('token')).rejects.toThrow(
		'without an ID'
	);
	expect(await discovery.userGuildIds('token')).toEqual(['3']);
});
