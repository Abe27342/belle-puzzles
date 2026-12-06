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
	const auth = { aad: { userId: 'returning-user' } };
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
	expect(restored.belleBotApi.queries.cachedHunt).toMatchObject(query);

	// redux-persist used -1 before the site set a version. Also cover absent
	// metadata and a newer schema left by a rolled-back deployment.
	for (const incompatible of [-1, undefined, version - 1, version + 1]) {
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
