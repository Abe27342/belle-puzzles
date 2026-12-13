import { useMemo, useSyncExternalStore } from 'react';

export function readLocalStorageItem(key: string) {
	try {
		return window.localStorage.getItem(key);
	} catch (error) {
		if (!(error instanceof DOMException)) {
			throw error;
		}
		console.warn(`Cannot read local storage key "${key}".`, error);
		return null;
	}
}

export function writeLocalStorageItem(key: string, value: string) {
	try {
		window.localStorage.setItem(key, value);
		return true;
	} catch (error) {
		if (!(error instanceof DOMException)) {
			throw error;
		}
		console.warn(`Cannot write local storage key "${key}".`, error);
		return false;
	}
}

/** Define once per key so hook consumers share same-tab writes, even when storage is unavailable. */
export function createLocalStorageSetting<T>(
	key: string,
	parse: (raw: string | null) => T,
	serialize: (value: T) => string
) {
	const listeners = new Set<() => void>();
	let tabOnly: string | undefined;

	function notify() {
		for (const listener of listeners) {
			listener();
		}
	}

	function onStorage(event: StorageEvent) {
		if (
			(event.key === key || event.key === null) &&
			(!event.storageArea || event.storageArea === window.localStorage)
		) {
			tabOnly = undefined;
			notify();
		}
	}

	function subscribe(listener: () => void) {
		listeners.add(listener);
		window.addEventListener('storage', onStorage);
		return () => {
			listeners.delete(listener);
			if (!listeners.size) {
				window.removeEventListener('storage', onStorage);
			}
		};
	}

	const snapshot = () => tabOnly ?? readLocalStorageItem(key);
	return {
		useValue() {
			const raw = useSyncExternalStore(subscribe, snapshot);
			return useMemo(() => parse(raw), [raw]);
		},
		set(value: T) {
			const raw = serialize(value);
			tabOnly = writeLocalStorageItem(key, raw) ? undefined : raw;
			// Native storage events are delivered to other tabs, not the writer.
			notify();
		},
	};
}
