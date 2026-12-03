/** Bounded LRU cache with absolute expiry timestamps (milliseconds since epoch). */
export class LruCache<K, V> {
	private readonly entries = new Map<K, { value: V; expiresAt: number }>();

	constructor(private readonly capacity: number) {
		if (!Number.isSafeInteger(capacity) || capacity < 1) {
			throw new RangeError('Cache capacity must be a positive integer.');
		}
	}

	get(key: K): V | undefined {
		const entry = this.entries.get(key);
		if (!entry) return undefined;
		this.entries.delete(key);
		if (entry.expiresAt <= Date.now()) return undefined;
		// Reinserting makes this the most recently used entry, without renewing it.
		this.entries.set(key, entry);
		return entry.value;
	}

	set(key: K, value: V, expiresAt: number): void {
		this.entries.delete(key);
		if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return;
		this.entries.set(key, { value, expiresAt });
		if (this.entries.size > this.capacity) {
			const oldest = this.entries.keys().next();
			if (!oldest.done) this.entries.delete(oldest.value);
		}
	}
}
