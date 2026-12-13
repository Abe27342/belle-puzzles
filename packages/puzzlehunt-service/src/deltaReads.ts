import type {
	HuntScope,
	HuntStateUpdate,
} from '@belle-puzzles/puzzlehunt-model/document';
import type { PuzzlehuntAppOptions } from './app.js';
import { LruCache } from './lruCache.js';

/** Share outstanding HTTP delta reads, never a completed view of a moving revision. */
export function createDeltaReader(
	store: Pick<PuzzlehuntAppOptions['store'], 'readUpdates'>,
	capacity = 256
) {
	const reads = new LruCache<string, Promise<HuntStateUpdate>>(capacity);
	return (scope: HuntScope, since: number): Promise<HuntStateUpdate> => {
		const key = JSON.stringify([scope.guildId, scope.huntId, since]);
		const pending = reads.get(key);
		if (pending) {
			return pending;
		}

		const read = store.readUpdates(scope, since).finally(() => {
			// An evicted read can settle after a new read for the same key starts.
			if (reads.get(key) === read) {
				reads.delete(key);
			}
		});
		reads.set(key, read);
		return read;
	};
}
