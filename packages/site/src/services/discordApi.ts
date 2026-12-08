import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { REHYDRATE } from 'redux-persist';
import { authorizeToDiscord, getDiscordToken } from '../store/auth';
import { createFetchFn } from './createFetch';

export interface User {
	id: string;
	email: string;
	avatar: string;
	username: string;
	global_name: string | null;
}

export const discordApi = createApi({
	reducerPath: 'discordApi',
	baseQuery: fetchBaseQuery({
		baseUrl: 'https://discord.com/api/v10',
		prepareHeaders: (headers, { getState }) => {
			const token = getDiscordToken(getState());
			headers.set('authorization', `Bearer ${token}`);
			return headers;
		},
		fetchFn: createFetchFn(authorizeToDiscord),
	}),
	tagTypes: ['user'],
	endpoints: (builder) => ({
		getUser: builder.query<User, void>({
			query: () => '/users/@me',
			providesTags: ['user'],
		}),
	}),
	extractRehydrationInfo: (action, { reducerPath }) => {
		if (action.type === REHYDRATE) {
			return action.payload?.[reducerPath];
		}
	},
});

export const { useGetUserQuery } = discordApi;
