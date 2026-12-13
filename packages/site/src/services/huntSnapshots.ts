import { openDB, type DBSchema, type IDBPTransaction } from 'idb';
import type {
	HuntScope,
	HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';
import {
	decodeHuntSnapshot,
	type HuntSnapshotCache,
} from '@belle-puzzles/puzzlehunt-model/http';

type Partition = { owner: string; service: string };
const lifetime = 7 * 24 * 60 * 60 * 1000;

interface SnapshotDatabase extends DBSchema {
	snapshots: {
		key: [string, string, string, string, number];
		value: Partition & { expiresAt: number; snapshot: HuntSnapshot };
		indexes: { expiresAt: number; owner: string };
	};
}

type Store = IDBPTransaction<
	SnapshotDatabase,
	['snapshots'],
	'readwrite'
>['store'];

async function withStore<T>(
	operation: (store: Store) => Promise<T>
): Promise<T | undefined> {
	if (!globalThis.indexedDB) {
		return;
	}
	const db = await openDB<SnapshotDatabase>('belle-hunt-snapshots', 2, {
		upgrade(db, oldVersion, _newVersion, tx) {
			if (oldVersion === 1) {
				// Old entries belong to Microsoft accounts, not Discord users.
				void tx.objectStore('snapshots').clear();
				return;
			}
			const store = db.createObjectStore('snapshots', {
				keyPath: [
					'owner',
					'service',
					'snapshot.guildId',
					'snapshot.huntId',
					'snapshot.revision',
				],
			});
			store.createIndex('expiresAt', 'expiresAt');
			store.createIndex('owner', 'owner');
		},
	});
	try {
		const tx = db.transaction('snapshots', 'readwrite');
		const [result] = await Promise.all([operation(tx.store), tx.done]);
		return result;
	} finally {
		db.close();
	}
}

function revisions(
	{ owner, service }: Partition,
	{ guildId, huntId }: HuntScope
) {
	const prefix = [owner, service, guildId, huntId];
	return IDBKeyRange.bound(
		[...prefix, 0],
		[...prefix, Number.MAX_SAFE_INTEGER]
	);
}

/** The signed-in account's committed snapshots for one document service. */
export class IndexedDbHuntSnapshotCache implements HuntSnapshotCache {
	constructor(
		private readonly partition: Partition,
		private readonly isSessionOpen: () => boolean
	) {}

	load(scope: HuntScope): Promise<HuntSnapshot | undefined> {
		return withStore(async (store) => {
			const expired = await store
				.index('expiresAt')
				.getAllKeys(IDBKeyRange.upperBound(Date.now()));
			for (const key of expired) {
				await store.delete(key);
			}
			const range = revisions(this.partition, scope);
			const record = await store.get(range);
			if (!record) {
				return;
			}
			try {
				if (!Number.isFinite(record.expiresAt)) {
					throw new Error('Invalid snapshot expiry.');
				}
				return decodeHuntSnapshot(record.snapshot, scope);
			} catch (error) {
				console.warn(
					'Discarding an invalid cached hunt snapshot.',
					error
				);
				await store.delete(range);
			}
		});
	}

	save(snapshot: HuntSnapshot, restoredRevision?: number): Promise<void> {
		return withStore(async (store) => {
			const key = await store.getKey(revisions(this.partition, snapshot));
			// The request or database open may have outlived the session.
			if (!this.isSessionOpen()) {
				return;
			}
			if (
				key &&
				key[4] >= snapshot.revision &&
				key[4] !== restoredRevision
			) {
				return;
			}
			if (key) {
				await store.delete(key);
			}
			await store.put({
				...this.partition,
				expiresAt: Date.now() + lifetime,
				snapshot,
			});
		});
	}

	static clearOwner(owner: string): Promise<void> {
		return withStore(async (store) => {
			for (const key of await store.index('owner').getAllKeys(owner)) {
				await store.delete(key);
			}
		}).catch((error) =>
			console.warn('Could not clear saved hunts on logout.', error)
		);
	}
}
