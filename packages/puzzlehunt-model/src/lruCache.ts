interface LruCacheOptions<V> {
	/** Which entries may be evicted to make room for a new one. Defaults to all entries. */
	canEvict?: (value: V) => boolean;
	/** Release a cached value on capacity eviction, expiry, replacement, or explicit deletion. */
	onEvict?: (value: V) => void;
}

/** Bounded LRU cache, optionally with absolute expiry timestamps (milliseconds since epoch). */
export class LruCache<K, V> {
	private readonly entries = new Map<K, { value: V; expiresAt: number }>();

	constructor(
		private readonly capacity: number,
		private readonly options: LruCacheOptions<V> = {}
	) {
		if (!Number.isSafeInteger(capacity) || capacity < 1) {
			throw new RangeError('Cache capacity must be a positive integer.');
		}
	}

	get(key: K): V | undefined {
		const entry = this.entries.get(key);
		if (!entry) {
			return undefined;
		}
		if (entry.expiresAt <= Date.now()) {
			this.delete(key);
			return undefined;
		}
		// Reinserting makes this the most recently used entry, without renewing it.
		this.entries.delete(key);
		this.entries.set(key, entry);
		return entry.value;
	}

	/** @returns false if the value is already expired, has invalid expiry, or every slot is protected. */
	set(key: K, value: V, expiresAt?: number): boolean {
		if (
			expiresAt !== undefined &&
			(!Number.isFinite(expiresAt) || expiresAt <= Date.now())
		) {
			this.delete(key);
			return false;
		}
		const previous = this.entries.get(key);
		if (previous) {
			// Updating the same value renews its entry without disposing it.
			if (Object.is(previous.value, value)) {
				this.entries.delete(key);
			} else {
				this.delete(key);
			}
		} else if (this.entries.size === this.capacity && !this.evictOldest()) {
			return false;
		}
		this.entries.set(key, { value, expiresAt: expiresAt ?? Infinity });
		return true;
	}

	/** Evict the least recently used eligible entry, if there is one. */
	private evictOldest(): boolean {
		for (const [key, { value }] of this.entries) {
			if (!this.options.canEvict || this.options.canEvict(value)) {
				return this.delete(key);
			}
		}
		return false;
	}

	get size(): number {
		return this.entries.size;
	}

	delete(key: K): boolean {
		const entry = this.entries.get(key);
		if (!entry) {
			return false;
		}
		this.entries.delete(key);
		this.options.onEvict?.(entry.value);
		return true;
	}

	*values(): IterableIterator<V> {
		for (const { value } of this.entries.values()) {
			yield value;
		}
	}
}
