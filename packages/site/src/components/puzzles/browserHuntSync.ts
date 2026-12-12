import type {
	HuntChangeSubscription,
	HuntModelSyncOptions,
} from '@belle-puzzles/puzzlehunt-model/http';

export type HuntSyncStatus =
	| 'connecting'
	| 'reconnecting'
	| 'live'
	| 'unavailable'
	| 'offline';

/** Owns observation only. The open model and its command queue outlive a pause. */
export function observeBrowserHunt(
	start: (options: HuntModelSyncOptions) => HuntChangeSubscription,
	setStatus: (status: HuntSyncStatus) => void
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
		setStatus(status);
		const onError = (error: unknown) => {
			if (signal.aborted) return;
			console.warn('Could not synchronize live hunt changes.', error);
			setStatus(navigator.onLine === false ? 'offline' : 'unavailable');
		};
		const stream = start({
			signal,
			onError,
			onSynced: () => {
				if (!signal.aborted) setStatus('live');
			},
		});
		void stream.done.catch(onError);
	}

	function reconcile(initial = false) {
		if (navigator.onLine === false) {
			pause();
			setStatus('offline');
		} else if (document.visibilityState === 'hidden') {
			if (active && hideTimer === undefined)
				hideTimer = window.setTimeout(pause, 60_000);
		} else {
			window.clearTimeout(hideTimer);
			hideTimer = undefined;
			if (!active) resume(initial ? 'connecting' : 'reconnecting');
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
