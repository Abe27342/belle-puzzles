import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createLocalStorageSetting } from './useLocalStorage';

const key = 'belle.test.setting';
const setting = () =>
	createLocalStorageSetting(key, (raw) => Number(raw ?? 5), String);

afterEach(() => {
	vi.restoreAllMocks();
	localStorage.removeItem(key);
});

it('shares a typed value between consumers and follows remote writes and clears', () => {
	const { useValue, set } = setting();
	const first = renderHook(useValue);
	const second = renderHook(useValue);
	expect(first.result.current).toBe(5);
	act(() => set(8));
	expect(localStorage.getItem(key)).toBe('8');
	expect(first.result.current).toBe(8);
	expect(second.result.current).toBe(8);
	first.unmount();

	localStorage.setItem(key, '12');
	fireEvent(
		window,
		new StorageEvent('storage', {
			key,
			storageArea: localStorage,
			newValue: '12',
		})
	);
	expect(second.result.current).toBe(12);
	localStorage.removeItem(key);
	fireEvent(
		window,
		new StorageEvent('storage', { key: null, storageArea: localStorage })
	);
	expect(second.result.current).toBe(5);
});

it('keeps a failed write usable in this tab without claiming it was persisted', () => {
	const { useValue, set } = setting();
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	const denied = new DOMException('Storage blocked', 'SecurityError');
	const read = vi
		.spyOn(Storage.prototype, 'getItem')
		.mockImplementation(() => {
			throw denied;
		});
	const write = vi
		.spyOn(Storage.prototype, 'setItem')
		.mockImplementation(() => {
			throw denied;
		});
	const first = renderHook(useValue);
	expect(first.result.current).toBe(5);
	act(() => set(9));
	expect(first.result.current).toBe(9);
	expect(warn).toHaveBeenCalledWith(expect.stringContaining(key), denied);
	first.unmount();
	read.mockRestore();
	write.mockRestore();
	expect(localStorage.getItem(key)).toBeNull();
	const second = renderHook(useValue);
	expect(second.result.current).toBe(9);
	act(() => set(10));
	expect(localStorage.getItem(key)).toBe('10');
});
