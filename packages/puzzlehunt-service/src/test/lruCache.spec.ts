import { expect, it } from 'vitest';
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
