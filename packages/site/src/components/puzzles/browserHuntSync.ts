import type { RefObject } from 'react';
import type {
	HuntChangeSubscription,
	HuntModelSyncOptions,
} from '@belle-puzzles/puzzlehunt-model/http';

export type HuntSyncPhase =
	| 'connecting'
	| 'reconnecting'
	| 'live'
	| 'unavailable'
	| 'offline';

export interface HuntSyncStatus {
	readonly phase: HuntSyncPhase | undefined;
	/** Read synchronously by model subscribers, even before React renders the live phase. */
	readonly firstLiveRevision: RefObject<number>;
}

/** Owns observation only. The open model and its command queue outlive a pause. */
export function observeBrowserHunt(
	start: (options: HuntModelSyncOptions) => HuntChangeSubscription,
	setStatus: (phase: HuntSyncPhase | undefined) => void
) {
	let active: AbortController | undefined;
	let hideTimer: number | undefined;

	function pause() {
		window.clearTimeout(hideTimer);
		hideTimer = undefined;
		active?.abort();
		active = undefined;
	}

	function resume(status: 'connecting' | 'reconnecting') {
		const { signal } = (active = new AbortController());
		// Start the stream immediately. Delay only the notice so a quick catch-up
		// doesn't flash a banner or announce a transient status to screen readers.
		setStatus(undefined);
		const notice = window.setTimeout(() => setStatus(status), 500);
		const cancelNotice = () => window.clearTimeout(notice);
		signal.addEventListener('abort', cancelNotice, { once: true });
		const onError = (error: unknown) => {
			if (signal.aborted) {
				return;
			}
			cancelNotice();
			console.warn('Could not synchronize live hunt changes.', error);
			setStatus(navigator.onLine === false ? 'offline' : 'unavailable');
		};
		const stream = start({
			signal,
			onError,
			onSynced: () => {
				if (signal.aborted) {
					return;
				}
				cancelNotice();
				setStatus('live');
			},
		});
		void stream.done.catch(onError);
	}

	function reconcile(initial = false) {
		if (navigator.onLine === false) {
			pause();
			setStatus('offline');
		} else if (document.visibilityState === 'hidden') {
			if (active && hideTimer === undefined) {
				hideTimer = window.setTimeout(pause, 60_000);
			}
		} else {
			window.clearTimeout(hideTimer);
			hideTimer = undefined;
			if (!active) {
				resume(initial ? 'connecting' : 'reconnecting');
			}
		}
	}

	const reconcileEvent = () => reconcile();
	window.addEventListener('offline', reconcileEvent);
	window.addEventListener('online', reconcileEvent);
	document.addEventListener('visibilitychange', reconcileEvent);
	reconcile(true);
	return () => {
		window.removeEventListener('offline', reconcileEvent);
		window.removeEventListener('online', reconcileEvent);
		document.removeEventListener('visibilitychange', reconcileEvent);
		pause();
	};
}
