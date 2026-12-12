import { describe, expect, it, vi } from 'vitest';
import { HuntCommandError } from '@belle-puzzles/puzzlehunt-model/document';
import { createDiscordHuntAuthorizer } from '../app.js';

const json = (value: unknown, status = 200) =>
	new Response(JSON.stringify(value), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});
const serviceToken = 'test-only-trusted-service-credential';
const discordClientId = '456';
const authorizationInfo = () => json({ application: { id: discordClientId } });

describe('Discord hunt authorization', () => {
	it.each([900000, 86400000])(
		'shares successful checks until Discord token expiry (%i ms)',
		async (lifetime) => {
			const start = Date.now();
			const now = vi.spyOn(Date, 'now').mockReturnValue(start);
			try {
				const expires = new Date(start + lifetime).toISOString();
				const fetch = vi.fn<typeof globalThis.fetch>(async (url) =>
					String(url).endsWith('/oauth2/@me')
						? json({
								application: { id: discordClientId },
								expires,
						  })
						: json([{ id: '123' }])
				);
				const authorize = createDiscordHuntAuthorizer({
					discordClientId,
					fetch,
				});
				const check = () => authorize('Bearer example', '123');
				await Promise.all([check(), check(), check()]);
				now.mockReturnValue(start + lifetime - 1);
				await check();
				expect(fetch).toHaveBeenCalledTimes(2);
				await expect(
					authorize('Bearer example', '789')
				).rejects.toMatchObject({ code: 'forbidden' });
				await authorize('Bearer other', '123');
				expect(fetch).toHaveBeenCalledTimes(6);
				now.mockReturnValue(start + lifetime);
				await expect(check()).rejects.toMatchObject({
					code: 'unauthorized',
				});
				expect(fetch).toHaveBeenCalledTimes(8);
			} finally {
				now.mockRestore();
			}
		}
	);

	it.each([undefined, 'not a timestamp'])(
		'does not cache a grant without a usable expiry (%s)',
		async (expires) => {
			const fetch = vi.fn<typeof globalThis.fetch>(async (url) =>
				String(url).endsWith('/oauth2/@me')
					? json({ application: { id: discordClientId }, expires })
					: json([{ id: '123' }])
			);
			const authorize = createDiscordHuntAuthorizer({
				discordClientId,
				fetch,
			});
			await authorize('Bearer example', '123');
			await authorize('Bearer example', '123');
			expect(fetch).toHaveBeenCalledTimes(4);
		}
	);

	it('propagates a guild lookup rate limit without caching the failure', async () => {
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(authorizationInfo())
			.mockResolvedValueOnce(
				new Response(null, {
					status: 429,
					headers: { 'Retry-After': '4.25' },
				})
			)
			.mockResolvedValueOnce(authorizationInfo())
			.mockResolvedValueOnce(json([{ id: '123' }]));
		const authorize = createDiscordHuntAuthorizer({
			discordClientId,
			fetch,
		});
		await expect(authorize('Bearer example', '123')).rejects.toMatchObject({
			retryAfter: '5',
		});
		await authorize('Bearer example', '123');
		expect(fetch).toHaveBeenCalledTimes(4);
	});

	it('accepts any guild member using the existing guilds OAuth scope', async () => {
		const fetch = vi
			.fn<typeof globalThis.fetch>(async () => json([{ id: '123' }]))
			.mockResolvedValueOnce(authorizationInfo());
		await createDiscordHuntAuthorizer({ discordClientId, fetch })(
			'Bearer user-token',
			'123'
		);
		expect(fetch.mock.calls[0][0]).toBe(
			'https://discord.com/api/v10/oauth2/@me'
		);
		expect(fetch.mock.calls[1][0]).toBe(
			'https://discord.com/api/v10/users/@me/guilds?limit=200&after=0'
		);
		for (const [, request] of fetch.mock.calls) {
			expect(request).toMatchObject({
				headers: { Authorization: 'Bearer user-token' },
				redirect: 'error',
			});
		}
	});

	it('paginates rather than denying members with many guilds', async () => {
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(authorizationInfo())
			.mockResolvedValueOnce(
				json(
					Array.from({ length: 200 }, (_, i) => ({
						id: String(i + 1),
					}))
				)
			)
			.mockResolvedValueOnce(json([{ id: '201' }]));
		await createDiscordHuntAuthorizer({ discordClientId, fetch })(
			'Bearer user-token',
			'201'
		);
		expect(fetch.mock.calls[2][0]).toContain('after=200');
	});

	it.each([
		['OAuth', 'fetch'],
		['OAuth', 'body'],
		['guilds', 'fetch'],
		['guilds', 'body'],
	])(
		'rejects a %s %s deadline without caching the result',
		async (lookup, phase) => {
			const fetch = vi.fn<typeof globalThis.fetch>();
			if (lookup === 'guilds')
				fetch.mockResolvedValueOnce(authorizationInfo());
			const timeout = new DOMException('Timed out', 'TimeoutError');
			const controller = new AbortController();
			const deadline = vi
				.spyOn(AbortSignal, 'timeout')
				.mockReturnValue(controller.signal);
			fetch.mockImplementationOnce(async () => {
				if (phase === 'fetch') throw timeout;
				const response = json({});
				vi.spyOn(response, 'json').mockImplementation(async () => {
					controller.abort(timeout);
					throw new DOMException('Body aborted', 'AbortError');
				});
				return response;
			});
			const authorize = createDiscordHuntAuthorizer({
				discordClientId,
				fetch,
			});
			try {
				await expect(
					authorize('Bearer user', '123')
				).rejects.toMatchObject({
					code: 'authorization-timeout',
				});
			} finally {
				deadline.mockRestore();
			}
			fetch
				.mockResolvedValueOnce(authorizationInfo())
				.mockResolvedValueOnce(json([{ id: '123' }]));
			await authorize('Bearer user', '123');
			expect(fetch).toHaveBeenCalledTimes(lookup === 'guilds' ? 4 : 3);
		}
	);

	it.each([
		['UND_ERR_CONNECT_TIMEOUT', true],
		['ECONNRESET', false],
	] as const)(
		'distinguishes a Node fetch deadline from other failures (%s)',
		async (code, isTimeout) => {
			const failure = new TypeError('fetch failed', {
				cause: Object.assign(new Error(), { code }),
			});
			const authorize = createDiscordHuntAuthorizer({
				discordClientId,
				fetch: vi.fn().mockRejectedValue(failure),
			});
			const check = expect(authorize('Bearer user', '123')).rejects;
			if (isTimeout)
				await check.toMatchObject({ code: 'authorization-timeout' });
			else await check.toBe(failure);
		}
	);

	it.each([undefined, '', 'Basic token', 'Bearer two tokens'])(
		'rejects missing or malformed credentials %#',
		async (header) => {
			const fetch = vi.fn<typeof globalThis.fetch>();
			await expect(
				createDiscordHuntAuthorizer({ discordClientId, fetch })(
					header,
					'123'
				)
			).rejects.toMatchObject({ code: 'unauthorized' });
			expect(fetch).not.toHaveBeenCalled();
		}
	);

	it('does not trust a guild supplied without membership proof', async () => {
		const fetch = vi
			.fn<typeof globalThis.fetch>(async () => json([{ id: '456' }]))
			.mockResolvedValueOnce(authorizationInfo());
		await expect(
			createDiscordHuntAuthorizer({ discordClientId, fetch })(
				'Bearer user-token',
				'123'
			)
		).rejects.toMatchObject({ code: 'forbidden' });
	});

	it.each([
		[401, 'unauthorized'],
		[403, 'forbidden'],
	] as const)(
		'maps Discord %i to a definitive %s rejection',
		async (status, code) => {
			const fetch = vi
				.fn<typeof globalThis.fetch>(async () => json({}, status))
				.mockResolvedValueOnce(authorizationInfo());
			await expect(
				createDiscordHuntAuthorizer({ discordClientId, fetch })(
					'Bearer user-token',
					'123'
				)
			).rejects.toMatchObject({ code });
		}
	);

	it.each([429, 500])(
		'surfaces Discord unavailability (%i), not a false permission denial',
		async (status) => {
			const fetch = vi
				.fn<typeof globalThis.fetch>(async () => json({}, status))
				.mockResolvedValueOnce(authorizationInfo());
			await expect(
				createDiscordHuntAuthorizer({ discordClientId, fetch })(
					'Bearer user-token',
					'123'
				)
			).rejects.not.toBeInstanceOf(HuntCommandError);
		}
	);

	it('accepts the trusted service locally without looking up guild membership', async () => {
		const fetch = vi.fn<typeof globalThis.fetch>();
		const authorize = createDiscordHuntAuthorizer({
			discordClientId,
			serviceToken,
			fetch,
		});
		await authorize(`Service ${serviceToken}`, '123');
		await authorize(`Service ${serviceToken}`, '789');
		await expect(
			authorize(`Service ${serviceToken}`, 'invalid')
		).rejects.toMatchObject({
			code: 'invalid-command',
		});
		expect(fetch).not.toHaveBeenCalled();
	});

	it('rejects Service when no credential is configured', async () => {
		const fetch = vi.fn<typeof globalThis.fetch>();
		await expect(
			createDiscordHuntAuthorizer({ discordClientId, fetch })(
				`Service ${serviceToken}`,
				'123'
			)
		).rejects.toMatchObject({ code: 'unauthorized' });
		expect(fetch).not.toHaveBeenCalled();
	});

	it.each(['Service invalid-service-token', `Bearer ${serviceToken}`])(
		'never forwards service credentials to Discord as OAuth tokens (%#)',
		async (header) => {
			const fetch = vi.fn<typeof globalThis.fetch>();
			const authorize = createDiscordHuntAuthorizer({
				discordClientId,
				serviceToken,
				fetch,
			});
			await expect(authorize(header, '123')).rejects.toMatchObject({
				code: 'unauthorized',
			});
			expect(fetch).not.toHaveBeenCalled();
		}
	);

	it('rejects another application before looking up guild memberships', async () => {
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(json({ application: { id: '789' } }))
			.mockResolvedValueOnce(json([{ id: '123' }]));
		await expect(
			createDiscordHuntAuthorizer({ discordClientId, fetch })(
				'Bearer other-app-token',
				'123'
			)
		).rejects.toMatchObject({ code: 'unauthorized' });
		expect(fetch).toHaveBeenCalledExactlyOnceWith(
			'https://discord.com/api/v10/oauth2/@me',
			expect.objectContaining({
				headers: { Authorization: 'Bearer other-app-token' },
			})
		);
	});

	it.each([{}, { application: null }, { application: { id: 456 } }])(
		'surfaces malformed authorization information rather than accepting it (%j)',
		async (information) => {
			const fetch = vi.fn<typeof globalThis.fetch>(async () =>
				json(information)
			);
			await expect(
				createDiscordHuntAuthorizer({ discordClientId, fetch })(
					'Bearer user-token',
					'123'
				)
			).rejects.not.toBeInstanceOf(HuntCommandError);
			expect(fetch).toHaveBeenCalledOnce();
		}
	);

	it.each([
		[401, 'unauthorized'],
		[403, 'forbidden'],
	] as const)(
		'rejects failed OAuth authorization (%i) before reading memberships',
		async (status, code) => {
			const fetch = vi.fn<typeof globalThis.fetch>(async () =>
				json({}, status)
			);
			await expect(
				createDiscordHuntAuthorizer({ discordClientId, fetch })(
					'Bearer user-token',
					'123'
				)
			).rejects.toMatchObject({ code });
			expect(fetch).toHaveBeenCalledOnce();
		}
	);

	it.each([429, 500])(
		'surfaces OAuth information unavailability (%i), not a permission denial',
		async (status) => {
			const fetch = vi.fn<typeof globalThis.fetch>(async () =>
				json({}, status)
			);
			await expect(
				createDiscordHuntAuthorizer({ discordClientId, fetch })(
					'Bearer user-token',
					'123'
				)
			).rejects.not.toBeInstanceOf(HuntCommandError);
			expect(fetch).toHaveBeenCalledOnce();
		}
	);

	it('requires an OAuth application ID when constructing the authorizer', () => {
		expect(() =>
			createDiscordHuntAuthorizer({ discordClientId: '' })
		).toThrow('Discord OAuth client ID is required');
	});
});
