import {
	createApi,
	fetchBaseQuery,
	type BaseQueryFn,
	type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';
import { REHYDRATE } from 'redux-persist';
import {
	authorizeToDiscord,
	getDiscordToken,
	getDiscordUser,
} from '../store/auth';
import type { RootState } from '../store/store';
import { createFetchFn } from './createFetch';
import { readHuntEndpoints } from './huntEndpoints';
import {
	parsePuzzlehuntDescriptor,
	type PuzzlehuntDescriptor,
} from '@belle-puzzles/puzzlehunt-model/http';

export type PuzzlehuntContext = PuzzlehuntDescriptor;

const fetchBot = fetchBaseQuery({
	baseUrl: readHuntEndpoints(import.meta.env, window.location).botBaseUrl,
	// The URLs are shared by all accounts; cache responses only in the owner-keyed query cache.
	cache: 'no-store',
	credentials: 'omit',
	redirect: 'error',
	fetchFn: createFetchFn(authorizeToDiscord),
});

const fetchForOwner: BaseQueryFn<
	{ owner: string; url: string },
	unknown,
	FetchBaseQueryError
> = ({ owner, url }, api, options) => {
	// A stale poll/refetch must not fill the old account's cache using the new token.
	const state = api.getState() as RootState;
	const token = getDiscordToken(state);
	if (!token || getDiscordUser(state)?.id !== owner)
		return { error: { status: 'CUSTOM_ERROR', error: 'Session changed.' } };
	return fetchBot(
		{ url, headers: { authorization: `Bearer ${token}` } },
		api,
		options
	);
};

export const belleBotApi = createApi({
	reducerPath: 'belleBotApi',
	baseQuery: fetchForOwner,
	endpoints: (builder) => ({
		// The account ID partitions the UI cache; only the bearer token identifies the caller to the bot.
		getMutualGuilds: builder.query<
			{ mutualGuilds: { id: string; name: string }[] },
			string
		>({
			query: (owner) => ({
				owner,
				url: '/api/discord/userId/mutualGuilds',
			}),
		}),
		getPuzzlehuntContext: builder.query<
			PuzzlehuntContext,
			{ owner: string; guildId: string }
		>({
			query: ({ owner, guildId }) => ({
				owner,
				url: `/guilds/${guildId}/puzzlehunt`,
			}),
			transformResponse(value: unknown, _meta, { guildId }) {
				const hunt = parsePuzzlehuntDescriptor(value);
				if (hunt.guildId !== guildId) {
					throw new Error(
						'Puzzlehunt metadata returned a different guild.'
					);
				}
				return hunt;
			},
		}),
	}),
	// See: https://redux-toolkit.js.org/rtk-query/usage/persistence-and-rehydration
	extractRehydrationInfo: (action, { reducerPath }) => {
		if (action.type === REHYDRATE) {
			return action.payload?.[reducerPath];
		}
	},
});

export const { useGetMutualGuildsQuery, useGetPuzzlehuntContextQuery } =
	belleBotApi;
