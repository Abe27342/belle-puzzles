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
import { belleBotApi } from '../services/belleBotApi';

const persistConfig = {
	key: 'root',
	// Never restore account data across incompatible session schemas.
	version: 3,
	migrate: async (saved, version) => {
		if (saved?._persist?.version === version) {
			return saved;
		}
		if (saved?._persist?.version === 2 && 'solutionFormat' in saved) {
			// Keep the public solver preference, not the old two-account login or query data.
			return {
				_persist: saved._persist,
				solutionFormat: saved.solutionFormat,
			};
		}
	},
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
		}).concat(belleBotApi.middleware),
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
	import.meta.hot.accept('./reducer', (updated) => {
		if (updated) {
			store.replaceReducer(
				persistReducer(persistConfig, updated.rootReducer)
			);
		}
	});
}
