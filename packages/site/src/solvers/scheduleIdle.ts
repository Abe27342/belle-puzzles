/** Schedule noncritical warmup and return a function that cancels it. */
export function scheduleIdle(work: () => void) {
	if (typeof window.requestIdleCallback === 'function') {
		const id = window.requestIdleCallback(work, { timeout: 2000 });
		return () => window.cancelIdleCallback(id);
	}
	const id = window.setTimeout(work, 200);
	return () => window.clearTimeout(id);
}
