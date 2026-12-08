import { LOCALSTORAGE_STATE } from '@bity/oauth2-auth-code-pkce';
import { afterEach, expect, it, vi } from 'vitest';
import { setPostRedirectPath } from '../redirect';
import { getDiscordToken, getDiscordUser, isLoggedIn } from '../store/auth';
import { logout } from '../store/logout';
import { store } from '../store/store';
import { finishAuthReturn } from './auth';

const user = { id: '123', username: 'hunter', avatar: null, global_name: null };
function callback() {
	window.history.replaceState(null, '', '/?code=test-code&state=state');
	localStorage.setItem('REDIRECTING_FROM_SERVICE', 'discord');
	localStorage.setItem(
		LOCALSTORAGE_STATE,
		JSON.stringify({
			codeVerifier: 'verifier',
			stateQueryParam: 'state',
		})
	);
	setPostRedirectPath('/hunt/123');
	return finishAuthReturn({
		request: new Request(location.href),
		params: {},
		context: {},
	});
}

afterEach(async () => {
	await store.dispatch(logout());
	vi.mocked(fetch).mockClear();
});

it('signs in with the profile returned for the exchanged Discord token and signs out locally', async () => {
	vi.mocked(fetch)
		.mockResolvedValueOnce(
			Response.json({ access_token: 'discord-token', expires_in: 3600 })
		)
		.mockResolvedValueOnce(Response.json(user));
	expect((await callback()).headers.get('Location')).toBe('/hunt/123');
	expect(fetch).toHaveBeenCalledTimes(2);
	expect(fetch).toHaveBeenLastCalledWith(
		'https://discord.com/api/v10/users/@me',
		expect.objectContaining({
			headers: { Authorization: 'Bearer discord-token' },
		})
	);
	expect(isLoggedIn(store.getState())).toBe(true);
	expect(getDiscordUser(store.getState())).toEqual(user);
	expect(getDiscordToken(store.getState())).toBe('discord-token');
	await store.dispatch(logout());
	expect(isLoggedIn(store.getState())).toBe(false);
	expect(getDiscordToken(store.getState())).toBeUndefined();
	expect(JSON.parse(localStorage.getItem(LOCALSTORAGE_STATE)!)).toEqual({});
	expect(fetch).toHaveBeenCalledTimes(2);
});

it('offers sign-in again without installing a token when profile lookup fails', async () => {
	vi.mocked(fetch)
		.mockResolvedValueOnce(
			Response.json({ access_token: 'discord-token', expires_in: 3600 })
		)
		.mockResolvedValueOnce(new Response(null, { status: 503 }));
	const location = new URL(
		(await callback()).headers.get('Location')!,
		window.location.origin
	);
	expect(location.pathname).toBe('/login');
	expect(location.searchParams.get('error')).toBe('discord');
	expect(location.searchParams.get('postLoginPathname')).toBe('/hunt/123');
	expect(getDiscordUser(store.getState())).toBeUndefined();
	expect(getDiscordToken(store.getState())).toBeUndefined();
});

it('returns from a bot invitation without exchanging its code as a user login', async () => {
	window.history.replaceState(null, '', '/?code=bot-invite-code');
	setPostRedirectPath('/servers');
	const response = await finishAuthReturn({
		request: new Request(location.href),
		params: {},
		context: {},
	});
	expect(response.headers.get('Location')).toBe('/servers');
	expect(fetch).not.toHaveBeenCalled();
	expect(getDiscordToken(store.getState())).toBeUndefined();
});
