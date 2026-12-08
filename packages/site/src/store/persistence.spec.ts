import { expect, it, vi } from 'vitest';

async function reloadStore() {
	vi.resetModules();
	const { store, persistor } = await import('./store');
	await vi.waitFor(() =>
		expect(persistor.getState().bootstrapped).toBe(true)
	);
	await persistor.flush();
	persistor.pause();
	return store.getState();
}

it('rehydrates only a matching Redux schema without clearing other local storage', async () => {
	const key = 'persist:root';
	const initial = await reloadStore();
	const { version } = initial._persist;
	const saved = JSON.parse(localStorage.getItem(key)!);
	expect(initial.theme).toBe('system');
	saved.theme = JSON.stringify('dark');
	const auth = {
		session: {
			user: {
				id: '123',
				username: 'returning-user',
				avatar: null,
				global_name: null,
			},
			context: {
				token: { value: 'token', expiry: '2030-01-01T00:00:00Z' },
			},
		},
	};
	saved.auth = JSON.stringify(auth);
	saved.solutionFormat = JSON.stringify('diagram');
	const query = {
		status: 'fulfilled',
		endpointName: 'getPuzzlehuntContext',
		data: { name: 'Cached hunt' },
	};
	saved.belleBotApi = JSON.stringify({
		...JSON.parse(saved.belleBotApi),
		queries: { cachedHunt: query },
	});
	localStorage.setItem('unrelated', 'keep');

	localStorage.setItem(key, JSON.stringify(saved));
	const restored = await reloadStore();
	expect(restored.auth).toEqual(auth);
	expect(restored.solutionFormat).toBe('diagram');
	expect(restored.theme).toBe('dark');
	expect(restored.belleBotApi.queries.cachedHunt).toMatchObject(query);

	// A current-schema session saved before theming has no theme key.
	delete saved.theme;
	localStorage.setItem(key, JSON.stringify(saved));
	const upgraded = await reloadStore();
	expect(upgraded.theme).toBe('system');
	expect(upgraded.auth).toEqual(auth);

	const legacy = {
		...saved,
		auth: JSON.stringify({ aad: { userId: 'old-owner' } }),
		_persist: JSON.stringify({ version: 2, rehydrated: true }),
	};
	localStorage.setItem(key, JSON.stringify(legacy));
	const migrated = await reloadStore();
	expect(migrated.auth).toEqual(initial.auth);
	expect(migrated.belleBotApi.queries).toEqual({});
	expect(migrated.solutionFormat).toBe('diagram');

	// redux-persist used -1 before the site set a version. Also cover absent
	// metadata and a newer schema left by a rolled-back deployment.
	for (const incompatible of [-1, undefined, 1, version + 1]) {
		localStorage.setItem(
			key,
			JSON.stringify({
				...saved,
				_persist:
					incompatible === undefined
						? undefined
						: JSON.stringify({
								version: incompatible,
								rehydrated: true,
						  }),
			})
		);
		const reset = await reloadStore();
		expect(reset.auth).toEqual(initial.auth);
		expect(reset.solutionFormat).toBe(initial.solutionFormat);
		expect(reset.belleBotApi.queries).toEqual({});
		expect(
			JSON.parse(JSON.parse(localStorage.getItem(key)!)._persist).version
		).toBe(version);
		expect(localStorage.getItem('unrelated')).toBe('keep');
	}
});
