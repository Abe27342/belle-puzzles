import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { REHYDRATE } from 'redux-persist';
import { authorizeToDiscord, getDiscordToken } from '../store/auth';
import { createFetchFn } from './createFetch';
import {
	parsePuzzlehuntDescriptor,
	type PuzzlehuntDescriptor,
} from '@belle-puzzles/puzzlehunt-model/http';

export type PuzzlehuntContext = PuzzlehuntDescriptor;

export function parsePuzzlehuntContext(value: unknown): PuzzlehuntContext {
	// Older bots return the Fluid fields without a backend discriminator.
	return parsePuzzlehuntDescriptor(
		typeof value === 'object' && value !== null && !('backend' in value)
			? { ...value, backend: 'fluid' }
			: value
	);
}

export const belleBotApi = createApi({
	reducerPath: 'belleBotApi',
	baseQuery: fetchBaseQuery({
		fetchFn: createFetchFn(authorizeToDiscord),
		prepareHeaders: (headers, { getState }) => {
			const token = getDiscordToken(getState());
			headers.set('authorization', `Bearer ${token}`);
			return headers;
		},
		baseUrl: import.meta.env.VITE_BELLE_BOT_BASE_URL,
	}),
	endpoints: (builder) => ({
		getPuzzlehuntContext: builder.query<
			PuzzlehuntContext,
			{ guildId: string }
		>({
			query: ({ guildId }) => `/guilds/${guildId}/puzzlehunt`,
			transformResponse(value: unknown, _meta, { guildId }) {
				const hunt = parsePuzzlehuntContext(value);
				if (hunt.backend === 'postgres' && hunt.guildId !== guildId) {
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

export const { useGetPuzzlehuntContextQuery } = belleBotApi;
