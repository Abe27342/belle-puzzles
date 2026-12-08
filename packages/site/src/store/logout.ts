import { belleBotApi } from '../services/belleBotApi';
import { IndexedDbHuntSnapshotCache } from '../services/huntSnapshots';
import { getDiscordUser, loggedOut, resetDiscordLogin } from './auth';
import type { AppDispatch, RootState } from './store';

/** Invalidate the session immediately, then remove this account's saved hunts. */
export const logout =
	() => async (dispatch: AppDispatch, getState: () => RootState) => {
		const owner = getDiscordUser(getState())?.id;
		dispatch(loggedOut());
		dispatch(belleBotApi.util.resetApiState());
		resetDiscordLogin();
		if (owner) await IndexedDbHuntSnapshotCache.clearOwner(owner);
	};
