import { configureStore } from '@reduxjs/toolkit';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { authReducer, login } from '../store/auth';

const guildId = '123456789012345678';
const hosted = 'https://combined.example.test';
const unrelatedBot = 'https://unrelated.example.test';
const local = 'http://localhost:3000';

beforeEach(() => vi.resetModules());
afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

it.each([
	{ mode: 'combined-host', origin: hosted },
	{ mode: 'production', origin: hosted },
	{ mode: 'local-postgres', origin: local },
])(
	'fixes the $mode metadata origin at import and uses bearer auth without cookies or redirects',
	async ({ mode, origin }) => {
		vi.stubEnv('MODE', mode);
		vi.stubEnv('PROD', mode !== 'local-postgres');
		vi.stubEnv('VITE_COMBINED_HOST_ORIGIN', hosted);
		vi.stubEnv('VITE_BELLE_BOT_CLIENT_ID', guildId);
		vi.stubEnv(
			'VITE_BELLE_BOT_BASE_URL',
			mode === 'local-postgres' ? local : unrelatedBot
		);
		vi.stubEnv('VITE_PUZZLEHUNT_SERVICE_BASE_URL', 'http://localhost:3001');
		const { belleBotApi: api } = await import('./belleBotApi');
		vi.stubEnv('VITE_COMBINED_HOST_ORIGIN', 'https://changed.example.test');
		vi.stubEnv('VITE_BELLE_BOT_BASE_URL', 'https://changed.example.test');

		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValue(new Response(null, { status: 404 }));
		vi.stubGlobal('fetch', fetch);
		const store = configureStore({
			reducer: { auth: authReducer, [api.reducerPath]: api.reducer },
			middleware: (getDefault) => getDefault().concat(api.middleware),
		});
		store.dispatch(
			login({
				user: {
					id: '123',
					username: 'hunter',
					avatar: null,
					global_name: null,
				},
				context: {
					token: { value: 'user-token', expiry: '2999-01-01' },
					scopes: [],
				},
			})
		);
		try {
			await store.dispatch(
				api.endpoints.getPuzzlehuntContext.initiate({
					guildId,
					userId: '123',
				})
			);
			expect(fetch).toHaveBeenCalledTimes(1);
			const [request] = fetch.mock.calls[0];
			if (!(request instanceof Request)) {
				throw new Error('Expected a metadata request');
			}
			expect(request.url).toBe(`${origin}/guilds/${guildId}/puzzlehunt`);
			expect(request.credentials).toBe('omit');
			expect(request.redirect).toBe('error');
			expect(request.headers.get('authorization')).toBe(
				'Bearer user-token'
			);
		} finally {
			store.dispatch(api.util.resetApiState());
		}
	}
);

it.each(['combined-host', 'production'])(
	'rejects a missing %s origin before issuing any request',
	async (mode) => {
		vi.stubEnv('MODE', mode);
		vi.stubEnv('VITE_COMBINED_HOST_ORIGIN', '');
		vi.stubEnv('VITE_BELLE_BOT_BASE_URL', unrelatedBot);
		const fetch = vi.fn();
		vi.stubGlobal('fetch', fetch);
		await expect(import('./belleBotApi')).rejects.toThrow(
			'VITE_COMBINED_HOST_ORIGIN'
		);
		expect(fetch).not.toHaveBeenCalled();
	}
);
