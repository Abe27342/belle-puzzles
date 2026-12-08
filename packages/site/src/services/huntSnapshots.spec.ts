import 'fake-indexeddb/auto';
import { deleteDB, openDB } from 'idb';
import { expect, it } from 'vitest';
import { IndexedDbHuntSnapshotCache } from './huntSnapshots';

it('discards snapshots owned by legacy accounts when first opened for Discord', async () => {
	const name = 'belle-hunt-snapshots';
	const db = await openDB(name, 1, {
		upgrade(db) {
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
	await db.put('snapshots', {
		owner: 'legacy-account',
		service: 'test',
		snapshot: { guildId: '123', huntId: 'hunt', revision: 1 },
		expiresAt: Date.now() + 60_000,
	});
	db.close();
	await IndexedDbHuntSnapshotCache.clearOwner('discord-account');
	const upgraded = await openDB(name);
	try {
		expect(await upgraded.count('snapshots')).toBe(0);
	} finally {
		upgraded.close();
		await deleteDB(name);
	}
});
