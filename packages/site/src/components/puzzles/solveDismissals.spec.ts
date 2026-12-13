import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
	dismissalRevision,
	recordDismissal,
	solveDismissalPrefix,
	startDismissalCleanup,
} from './solveDismissals';

const day = 24 * 60 * 60 * 1000;
const key = solveDismissalPrefix + 'user:guild:hunt:puzzle:ANSWER';

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
});
afterEach(() => {
	localStorage.clear();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it('honors a dismissal for exactly 24 hours, without extending it on a stale write', () => {
	recordDismissal(key, 42);
	const marker = localStorage.getItem(key);
	vi.advanceTimersByTime(day - 1);
	recordDismissal(key, 41);
	expect(localStorage.getItem(key)).toBe(marker);
	expect(dismissalRevision(marker)).toBe(42);
	vi.advanceTimersByTime(1);
	expect(dismissalRevision(marker)).toBe(0);
	const stop = startDismissalCleanup();
	expect(localStorage.getItem(key)).toBeNull();
	stop();
});

it('sweeps only dismissal keys across hunts and gives undated markers one final day', () => {
	const legacyKey =
		solveDismissalPrefix + 'other:guild:old-hunt:puzzle:ANSWER';
	localStorage.setItem(legacyKey, '21');
	localStorage.setItem('belle.solveNotifications', 'all');
	const stop = startDismissalCleanup();
	const migrated = localStorage.getItem(legacyKey);
	expect(migrated).not.toBe('21');
	expect(dismissalRevision(migrated)).toBe(21);
	vi.advanceTimersByTime(day / 2);
	recordDismissal(key, 42);
	vi.advanceTimersByTime(day / 2);
	expect(localStorage.getItem(legacyKey)).toBeNull();
	expect(dismissalRevision(localStorage.getItem(key))).toBe(42);
	expect(localStorage.getItem('belle.solveNotifications')).toBe('all');
	stop();
	vi.advanceTimersByTime(day);
	expect(localStorage.getItem(key)).not.toBeNull(); // No sweeps after leaving the hunt.
});
