import { createAction, createReducer } from '@reduxjs/toolkit';
import type { RootState } from './store';
import { AccessContext, OAuth2AuthCodePKCE } from '@bity/oauth2-auth-code-pkce';
import { setPostRedirectPath } from '../redirect';
import { fetchDiscordUser, type User } from '../services/discordApi';

interface DiscordSession {
	context: AccessContext;
	user: User;
}

export const login = createAction<DiscordSession>('auth/login');
export const loggedOut = createAction('auth/logout');

const discordOauthApi = 'https://discord.com/api/oauth2';

export const authReducer = createReducer<{ session?: DiscordSession }>(
	{},
	(builder) => {
		builder
			.addCase(login, (_, { payload }) => ({ session: payload }))
			.addCase(loggedOut, () => ({}));
	}
);

export const getDiscordToken = (state: RootState): string | undefined =>
	state.auth.session?.context.token.value;

export const getDiscordUser = (state: RootState): User | undefined =>
	state.auth.session?.user;

export const getDiscordUserId = (state: RootState): string | undefined =>
	getDiscordUser(state)?.id;

export const isLoggedIn = (state: RootState) =>
	!!state.auth.session &&
	Date.parse(state.auth.session.context.token.expiry) > Date.now();

// https://discord.com/developers/docs/topics/oauth2#shared-resources-oauth2-scopes
const scopes = ['identify', 'guilds'];

// TODO: Review usage of this with service patterns. Probably a better way to integrate it.
const discordOAuth = new OAuth2AuthCodePKCE({
	authorizationUrl: `${discordOauthApi}/authorize`,
	tokenUrl: `${discordOauthApi}/token`,
	clientId: import.meta.env.VITE_BELLE_BOT_CLIENT_ID,
	redirectUrl: window.location.origin,
	scopes,
	onAccessTokenExpiry: (refreshAccessToken) => {
		return refreshAccessToken();
	},
	onInvalidGrant: () => {},
});

const discordAuthorizeApi = 'https://discord.com/oauth2/authorize';

const REDIRECTING_FROM_SERVICE_KEY = 'REDIRECTING_FROM_SERVICE';

export function resetDiscordLogin() {
	discordOAuth.reset();
	window.localStorage.removeItem(REDIRECTING_FROM_SERVICE_KEY);
	setPostRedirectPath(null);
}

export async function authorizeToDiscord(
	postLoginPathname?: string
): Promise<void> {
	setPostRedirectPath(postLoginPathname ?? window.location.pathname);
	window.localStorage.setItem(REDIRECTING_FROM_SERVICE_KEY, 'discord');
	await discordOAuth.fetchAuthorizationCode();
}

export function createAddBotToServerUrl(): string {
	const params = new URLSearchParams({
		client_id: import.meta.env.VITE_BELLE_BOT_CLIENT_ID,
		/* This is a bit flag constant derived with discord's application website. If we want more fancy things, we may want to adjust it to
		 * actually do the logic. Right now it has:
		 * - Manage Roles
		 * - Manage Channels
		 * - Read messages/View Channels
		 * - Send Messages
		 * - Create Public Threads
		 * - Create Private Threads
		 * - Send Messages in Threads
		 * - Manage Messages
		 * - Manage Threads
		 * - Read Message History
		 * - Add Reactions
		 * - Use Slash Commands
		 * - Pin Messages
		 */
		permissions: '2252197366672464',
		redirect_uri: window.location.origin,
		response_type: 'code',
		scope: ['bot', ...scopes].join(' '),
	});
	return `${discordAuthorizeApi}?${params}`;
}

export async function readDiscordLogin(
	signal: AbortSignal
): Promise<DiscordSession | undefined> {
	// Bot installation also redirects to the root, but isn't a user sign-in.
	if (
		window.localStorage.getItem(REDIRECTING_FROM_SERVICE_KEY) !== 'discord'
	) {
		return;
	}
	if (!(await discordOAuth.isReturningFromAuthServer())) {
		return;
	}
	window.localStorage.removeItem(REDIRECTING_FROM_SERVICE_KEY);
	const context = await discordOAuth.getAccessToken();
	const user = await fetchDiscordUser(context.token.value, signal);
	return { context, user };
}
