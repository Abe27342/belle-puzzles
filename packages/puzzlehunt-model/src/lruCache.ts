/** Bounded LRU cache, optionally with absolute expiry timestamps (milliseconds since epoch). */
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
		// Reinserting makes this the most recently used entry, without renewing it.
		this.entries.delete(key);
		if (entry.expiresAt <= Date.now()) return undefined;
		this.entries.set(key, entry);
		return entry.value;
	}

	set(key: K, value: V, expiresAt?: number): void {
		this.entries.delete(key);
		if (
			expiresAt !== undefined &&
			(!Number.isFinite(expiresAt) || expiresAt <= Date.now())
		) {
			return;
		}
		this.entries.set(key, { value, expiresAt: expiresAt ?? Infinity });
		if (this.entries.size > this.capacity) {
			const oldest = this.entries.keys().next();
			if (!oldest.done) this.entries.delete(oldest.value);
		}
	}

	get size(): number {
		return this.entries.size;
	}

	delete(key: K): boolean {
		return this.entries.delete(key);
	}

	*values(): IterableIterator<V> {
		for (const { value } of this.entries.values()) yield value;
	}
}
