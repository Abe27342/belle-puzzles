import {
	readLocalStorageItem,
	writeLocalStorageItem,
} from '../../useLocalStorage';

export const solveDismissalPrefix = 'belle.solveDismissed:';
const hour = 60 * 60 * 1000;
const lifetime = 24 * hour;

// New markers are "revision:expiresAt". Older clients wrote only the revision.
function decode(raw: string) {
	const parts = /^(\d+)(?::(\d+))?$/.exec(raw);
	if (parts) {
		const revision = Number(parts[1]);
		const expiresAt = parts[2] === undefined ? undefined : Number(parts[2]);
		if (
			Number.isSafeInteger(revision) &&
			(expiresAt === undefined || Number.isSafeInteger(expiresAt))
		) {
			return { revision, expiresAt };
		}
	}
	console.warn('Ignoring an invalid solve dismissal marker.');
}

export function dismissalRevision(raw: string | null): number {
	const marker = raw === null ? undefined : decode(raw);
	return marker &&
		(marker.expiresAt === undefined || marker.expiresAt > Date.now())
		? marker.revision
		: 0;
}

export function recordDismissal(key: string, revision: number) {
	if (dismissalRevision(readLocalStorageItem(key)) < revision) {
		writeLocalStorageItem(key, `${revision}:${Date.now() + lifetime}`);
	}
}

function pruneDismissals() {
	const now = Date.now();
	try {
		const storage = window.localStorage;
		for (const key of Object.keys(storage)) {
			if (!key.startsWith(solveDismissalPrefix)) {
				continue;
			}
			const raw = storage.getItem(key);
			if (raw === null) {
				continue;
			}
			const marker = decode(raw);
			if (
				!marker ||
				(marker.expiresAt !== undefined && marker.expiresAt <= now)
			) {
				storage.removeItem(key);
			} else if (marker.expiresAt === undefined) {
				// No creation date is available. Give legacy markers one final retention window.
				writeLocalStorageItem(
					key,
					`${marker.revision}:${now + lifetime}`
				);
			}
		}
	} catch (error) {
		if (!(error instanceof DOMException)) {
			throw error;
		}
		console.warn('Cannot clean up solve dismissal markers.', error);
	}
}

export function startDismissalCleanup() {
	pruneDismissals();
	const timer = window.setInterval(pruneDismissals, hour);
	return () => window.clearInterval(timer);
}
