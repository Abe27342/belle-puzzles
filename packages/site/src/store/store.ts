import { configureStore } from '@reduxjs/toolkit';
import {
	FLUSH,
	REHYDRATE,
	PAUSE,
	PERSIST,
	PURGE,
	REGISTER,
	persistStore,
	persistReducer,
	type PersistConfig,
} from 'redux-persist';
import storage from 'redux-persist/lib/storage';
import { rootReducer } from './reducer';
import { discordApi } from '../services/discordApi';
import { swaApi } from '../services/swaApi';
import { belleBotApi } from '../services/belleBotApi';

const persistConfig = {
	key: 'root',
	// Bump on incompatible changes to discard the entire saved Redux state.
	version: 1,
	migrate: async (saved, version) =>
		saved?._persist?.version === version ? saved : undefined,
	storage,
} satisfies PersistConfig<ReturnType<typeof rootReducer>>;

export const store = configureStore({
	reducer: persistReducer(persistConfig, rootReducer),
	middleware: (getDefaultMiddleware) =>
		getDefaultMiddleware({
			serializableCheck: {
				ignoredActions: [
					FLUSH,
					REHYDRATE,
					PAUSE,
					PERSIST,
					PURGE,
					REGISTER,
				],
			},
		}).concat(
			discordApi.middleware,
			swaApi.middleware,
			belleBotApi.middleware
		),
});
export const persistor = persistStore(store);

export type AppStore = typeof store;
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
export type AppThunkApiConfig = {
	store: typeof store;
	dispatch: AppDispatch;
	state: RootState;
};

if (import.meta.hot) {
	// Note: this code is unvetted. It's very possible HMR doesn't quite work yet. However, this is basically
	// what's suggested by https://github.com/rt2zz/redux-persist/blob/master/docs/hot-module-replacement.md
	import.meta.hot?.accept('./reducer', () => {
		const nextRootReducer = require('./reducer').rootReducer;
		store.replaceReducer(persistReducer(persistConfig, nextRootReducer));
	});
}
