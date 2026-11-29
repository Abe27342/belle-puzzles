import type { PuzzleScene } from '@belle-puzzles/solver';
import { PromiseQueue } from './promiseQueue';

interface RenderedDiagram {
	png: Blob;
	/** Intended display width in CSS pixels. */
	width: number;
	/** Intended display height in CSS pixels */
	height: number;
}

type RendererWindow = Window & {
	/**
	 * @param scene Grid dimensions in cells and marks at zero-based cell coordinates.
	 * @param pixelRatio Device pixels per CSS pixel, from the displaying window. This information
	 * is used to pick an appropriate resolution and forced width/height for the returned image that will
	 * look good on the active screen.
	 */
	renderScene?: (
		scene: PuzzleScene,
		pixelRatio: number
	) => Promise<RenderedDiagram>;
};

type DrawScene = NonNullable<RendererWindow['renderScene']>;

function loadBridge(frame: HTMLIFrameElement): Promise<DrawScene> {
	return new Promise((resolve, reject) => {
		frame.onload = () => {
			const draw = (frame.contentWindow as RendererWindow | null)
				?.renderScene;
			if (draw) resolve(draw);
			else reject(new Error('Penpa renderer unavailable.'));
		};
		frame.onerror = () => reject(new Error('Cannot load Penpa renderer.'));
		frame.hidden = true;
		frame.title = 'Penpa diagram renderer';
		frame.src = '/solver-assets/penpa/host.html';
		document.body.appendChild(frame);
	});
}

class PenpaHost {
	readonly #frame = document.createElement('iframe');
	readonly #queue = new PromiseQueue();
	// Loading completes before the queue draws, so at most one operation needs interrupting.
	#interrupt?: (reason: Error) => void;
	#closed?: Error;
	readonly ready = this.#runWithDeadline(() => loadBridge(this.#frame)).catch(
		(error) => {
			this.dispose(error);
			throw error;
		}
	);

	get disposed() {
		return this.#closed !== undefined;
	}

	dispose(
		reason: Error = new DOMException('Solver page closed', 'AbortError')
	) {
		if (this.disposed) return;
		this.#closed = reason;
		this.#interrupt?.(reason);
		this.#frame.onload = this.#frame.onerror = null;
		this.#frame.remove();
	}

	render(scene: PuzzleScene) {
		return this.#queue.enqueue(async () => {
			const draw = await this.ready;
			const { png, width, height } = await this.#runWithDeadline(() =>
				draw(scene, window.devicePixelRatio)
			);
			return {
				png: new Blob([png], { type: 'image/png' }),
				width,
				height,
			};
		});
	}

	// Both loading and drawing can stall. Retire the entire iframe on timeout:
	// a timed-out draw may still be using Penpa's global board.
	async #runWithDeadline<T>(start: () => Promise<T>): Promise<T> {
		if (this.#closed) throw this.#closed;
		const timer = window.setTimeout(
			() => this.dispose(new Error('Penpa renderer timed out.')),
			30_000
		);
		try {
			return await new Promise<T>((resolve, reject) => {
				this.#interrupt = reject;
				start().then(resolve, reject);
			});
		} finally {
			window.clearTimeout(timer);
			this.#interrupt = undefined;
		}
	}
}

let host: PenpaHost | undefined;
function getHost() {
	if (!host || host.disposed) host = new PenpaHost();
	return host;
}

function scheduleIdle(work: () => void) {
	if (typeof window.requestIdleCallback === 'function') {
		const id = window.requestIdleCallback(work, { timeout: 2000 });
		return () => window.cancelIdleCallback(id);
	}
	const id = window.setTimeout(work, 200);
	return () => window.clearTimeout(id);
}

/**
 * Prepares and warms up the Penpa renderer for use. This is a performance optimization: users can call
 * {@link renderPenpaScene} without calling this, but doing so may result in longer latencies.
 * @returns
 * A function that cleans up resources (i.e. the iframe) associated with the Penpa renderer.
 */
export function preparePenpaRenderer() {
	const cancel = scheduleIdle(() => {
		getHost().ready.catch((error) => {
			if (error?.name !== 'AbortError')
				console.warn('Penpa prefetch failed:', error);
		});
	});
	return () => {
		cancel();
		host?.dispose();
		host = undefined;
	};
}

export function renderPenpaScene(scene: PuzzleScene): Promise<RenderedDiagram> {
	return getHost().render(scene);
}
