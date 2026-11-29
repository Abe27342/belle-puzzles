/** Runs one job at a time, in submission order. A failure only rejects that job. */
export class PromiseQueue {
	#tail: Promise<unknown> = Promise.resolve();

	/**
	 * @remarks
	 * Callers should not rely on unhandled-rejection reporting: enqueueing the next job attaches a rejection handler
	 * to this promise.
	 *
	 * Callers can ensure this by doing one of:
	 * - await the returned promise
	 * - attach a `.catch()` handler
	 * - return the promise directly to a caller that will handle it
	 */
	enqueue<T>(job: () => Promise<T>): Promise<T> {
		const result = this.#tail.then(job, job);
		this.#tail = result;
		return result;
	}
}
