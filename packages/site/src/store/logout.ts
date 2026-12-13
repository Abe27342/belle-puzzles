import { belleBotApi } from '../services/belleBotApi';
import { IndexedDbHuntSnapshotCache } from '../services/huntSnapshots';
import { getDiscordUserId, loggedOut, resetDiscordLogin } from './auth';
import type { AppDispatch, RootState } from './store';

/** Invalidate the session immediately, then remove this account's saved hunts. */
export const logout =
	() => async (dispatch: AppDispatch, getState: () => RootState) => {
		const userId = getDiscordUserId(getState());
		dispatch(loggedOut());
		dispatch(belleBotApi.util.resetApiState());
		resetDiscordLogin();
		if (userId) {
			await IndexedDbHuntSnapshotCache.clearOwner(userId);
		}
	};
