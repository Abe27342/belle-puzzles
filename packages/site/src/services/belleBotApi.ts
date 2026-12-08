import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { REHYDRATE } from 'redux-persist';
import { authorizeToDiscord, getDiscordToken } from '../store/auth';
import { createFetchFn } from './createFetch';
import { readHuntEndpoints } from './huntEndpoints';
import {
	parsePuzzlehuntDescriptor,
	type PuzzlehuntDescriptor,
} from '@belle-puzzles/puzzlehunt-model/http';

export type PuzzlehuntContext = PuzzlehuntDescriptor;

export const belleBotApi = createApi({
	reducerPath: 'belleBotApi',
	baseQuery: fetchBaseQuery({
		baseUrl: readHuntEndpoints(import.meta.env, window.location).botBaseUrl,
		credentials: 'omit',
		redirect: 'error',
		fetchFn: createFetchFn(authorizeToDiscord),
		prepareHeaders: (headers, { getState }) => {
			const token = getDiscordToken(getState());
			headers.set('authorization', `Bearer ${token}`);
			return headers;
		},
	}),
	endpoints: (builder) => ({
		// The account ID partitions the UI cache; only the bearer token identifies the caller to the bot.
		getMutualGuilds: builder.query<
			{ mutualGuilds: { id: string; name: string }[] },
			string
		>({
			query: () => '/api/discord/userId/mutualGuilds',
		}),
		getPuzzlehuntContext: builder.query<
			PuzzlehuntContext,
			{ guildId: string }
		>({
			query: ({ guildId }) => `/guilds/${guildId}/puzzlehunt`,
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
