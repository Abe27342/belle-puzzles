import { afterEach, expect, it, vi } from 'vitest';
import type { HuntModelSyncOptions } from '@belle-puzzles/puzzlehunt-model/http';
import { observeBrowserHunt } from './browserHuntSync';

function browser() {
	vi.useFakeTimers();
	const visibility = vi.spyOn(document, 'visibilityState', 'get');
	const online = vi.spyOn(navigator, 'onLine', 'get');
	visibility.mockReturnValue('visible');
	online.mockReturnValue(true);
	const start = vi.fn((_options: HuntModelSyncOptions) => ({
		close: vi.fn(),
		reconnect: vi.fn(),
		done: new Promise<void>(() => {}),
	}));
	const status = vi.fn();
	const dispose = observeBrowserHunt(start, status);
	return {
		start,
		status,
		dispose,
		options: () => start.mock.lastCall[0],
		show(state: DocumentVisibilityState) {
			visibility.mockReturnValue(state);
			document.dispatchEvent(new Event('visibilitychange'));
		},
		network(connected: boolean) {
			online.mockReturnValue(connected);
			window.dispatchEvent(new Event(connected ? 'online' : 'offline'));
		},
	};
}

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it('keeps short hides connected, pauses at 60 seconds, and resumes only once', () => {
	const b = browser();
	try {
		const first = b.options();
		b.show('hidden');
		vi.advanceTimersByTime(59_999);
		b.show('visible');
		vi.advanceTimersByTime(60_000);
		expect(first.signal.aborted).toBe(false);
		expect(b.start).toHaveBeenCalledTimes(1);
		b.show('hidden');
		vi.advanceTimersByTime(60_000);
		expect(first.signal.aborted).toBe(true);
		b.show('visible');
		b.show('visible');
		expect(b.start).toHaveBeenCalledTimes(2);
		first.onSynced();
		vi.advanceTimersByTime(499);
		expect(b.status).not.toHaveBeenCalledWith('reconnecting');
		vi.advanceTimersByTime(1);
		expect(b.status).toHaveBeenLastCalledWith('reconnecting');
		b.options().onSynced();
		expect(b.status).toHaveBeenLastCalledWith('live');
	} finally {
		b.dispose();
	}
});

it('starts immediately without ever announcing a quick connection or reconnection', () => {
	const b = browser();
	try {
		expect(b.start).toHaveBeenCalledOnce();
		b.options().onSynced();
		vi.advanceTimersByTime(500);
		expect(b.status).not.toHaveBeenCalledWith('connecting');

		b.network(false);
		expect(b.status).toHaveBeenLastCalledWith('offline');
		b.network(true);
		expect(b.start).toHaveBeenCalledTimes(2);
		expect(b.status).toHaveBeenLastCalledWith(undefined);
		vi.advanceTimersByTime(499);
		b.options().onSynced();
		vi.advanceTimersByTime(500);
		expect(b.status).toHaveBeenLastCalledWith('live');
		expect(b.status).not.toHaveBeenCalledWith('reconnecting');
	} finally {
		b.dispose();
	}
});

it('shows offline and failures immediately without a delayed progress notice replacing them', () => {
	const b = browser();
	try {
		vi.advanceTimersByTime(100);
		b.network(false);
		expect(b.status).toHaveBeenLastCalledWith('offline');
		vi.advanceTimersByTime(500);
		expect(b.status).toHaveBeenLastCalledWith('offline');

		b.network(true);
		b.options().onError(new Error('Stream unavailable'));
		expect(b.status).toHaveBeenLastCalledWith('unavailable');
		vi.advanceTimersByTime(500);
		expect(b.status).toHaveBeenLastCalledWith('unavailable');
	} finally {
		b.dispose();
	}
});

it('waits for both visibility and connectivity, even if they return in different orders', () => {
	const b = browser();
	try {
		b.network(false);
		expect(b.options().signal.aborted).toBe(true);
		expect(b.status).toHaveBeenLastCalledWith('offline');
		b.show('hidden');
		b.network(true);
		expect(b.start).toHaveBeenCalledTimes(1);
		b.show('visible');
		expect(b.start).toHaveBeenCalledTimes(2);
		b.show('hidden');
		b.network(false);
		b.show('visible');
		expect(b.start).toHaveBeenCalledTimes(2);
		b.network(true);
		b.network(true);
		expect(b.start).toHaveBeenCalledTimes(3);
	} finally {
		b.dispose();
	}
});

it('cleans up a pending hide and ignores events after leaving the hunt', () => {
	const b = browser();
	b.show('hidden');
	b.dispose();
	expect(b.options().signal.aborted).toBe(true);
	expect(vi.getTimerCount()).toBe(0);
	b.network(false);
	b.network(true);
	b.show('visible');
	expect(b.start).toHaveBeenCalledTimes(1);
});
