import { expect, it, vi } from 'vitest';
import { LruCache } from '../lruCache.js';

it('evicts the least recently used entry after reads and replacements', () => {
	const cache = new LruCache<string, number>(2);
	const expires = Date.now() + 60000;
	cache.set('a', 1, expires);
	cache.set('b', 2, expires);
	expect(cache.get('a')).toBe(1);
	cache.set('c', 3, expires);
	expect(cache.get('b')).toBeUndefined();
	cache.set('a', 4, expires);
	cache.set('d', 5, expires);
	expect(cache.get('c')).toBeUndefined();
	expect(cache.get('a')).toBe(4);
	expect(cache.get('d')).toBe(5);
});

it('releases removed values once, but not on a cache hit or renewal', () => {
	const onEvict = vi.fn();
	const cache = new LruCache<string, number>(2, { onEvict });
	cache.set('a', 1);
	cache.set('b', 2);
	cache.get('a');
	cache.set('a', 1);
	expect(onEvict).not.toHaveBeenCalled();

	cache.set('c', 3); // evicts b
	cache.set('a', 4); // replaces a
	cache.delete('a');
	cache.delete('a');
	expect(onEvict.mock.calls).toEqual([[2], [1], [4]]);
});

it('releases expired entries when read or replaced with an invalid expiry', () => {
	vi.useFakeTimers();
	try {
		const onEvict = vi.fn();
		const cache = new LruCache<string, number>(2, { onEvict });
		cache.set('a', 1, Date.now() + 100);
		vi.advanceTimersByTime(100);
		expect(cache.get('a')).toBeUndefined();
		cache.set('b', 2);
		expect(cache.set('b', 3, NaN)).toBe(false);
		expect(cache.size).toBe(0);
		expect(onEvict.mock.calls).toEqual([[1], [2]]);
	} finally {
		vi.useRealTimers();
	}
});

it('skips protected entries and leaves the cache alone if every entry is protected', () => {
	const onEvict = vi.fn();
	const cache = new LruCache<string, number>(2, {
		canEvict: (value) => value > 0,
		onEvict,
	});
	cache.set('a', 0);
	cache.set('b', 1);
	expect(cache.set('c', -1)).toBe(true);
	expect(cache.set('d', 2)).toBe(false);
	expect([...cache.values()]).toEqual([0, -1]);
	expect(onEvict.mock.calls).toEqual([[1]]);
});
