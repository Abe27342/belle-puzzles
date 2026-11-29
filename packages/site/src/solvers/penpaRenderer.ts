import type { PuzzleScene } from '@belle-puzzles/solver';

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

function createHost() {
	const frame = document.createElement('iframe');
	frame.hidden = true;
	frame.title = 'Penpa diagram renderer';
	frame.src = '/solver-assets/penpa/host.html';
	const controller = new AbortController();
	const { signal } = controller;
	function dispose(
		reason: unknown = new DOMException('Solver page closed', 'AbortError')
	) {
		controller.abort(reason);
		frame.onload = frame.onerror = null;
		frame.remove();
	}

	async function bounded<T>(work: Promise<T>): Promise<T> {
		let abort!: () => void;
		const interrupted = new Promise<never>((_, reject) => {
			abort = () => reject(signal.reason);
			signal.addEventListener('abort', abort);
		});
		const timer = window.setTimeout(
			() => dispose(new Error('Penpa renderer timed out.')),
			30_000
		);
		try {
			return await Promise.race([work, interrupted]);
		} finally {
			window.clearTimeout(timer);
			signal.removeEventListener('abort', abort);
		}
	}

	const ready = bounded(
		new Promise<NonNullable<RendererWindow['renderScene']>>(
			(resolve, reject) => {
				frame.onload = () => {
					const render = (
						frame.contentWindow as RendererWindow | null
					)?.renderScene;
					if (render) resolve(render);
					else reject(new Error('Penpa renderer unavailable.'));
				};
				frame.onerror = () =>
					reject(new Error('Cannot load Penpa renderer.'));
				document.body.appendChild(frame);
			}
		)
	).catch((error) => {
		dispose(error);
		throw error;
	});

	// Penpa uses a global active board; do not start the next draw until toBlob finishes.
	let tail = Promise.resolve();
	function render(scene: PuzzleScene) {
		const result = tail.then(async () => {
			const draw = await ready;
			signal.throwIfAborted();
			const { png, width, height } = await bounded(
				draw(scene, window.devicePixelRatio)
			);
			return {
				png: new Blob([png], { type: 'image/png' }),
				width,
				height,
			};
		});
		// The caller receives the original rejection; later scenes still get a turn.
		tail = result.then(
			() => undefined,
			() => undefined
		);
		return result;
	}
	return { ready, render, dispose, signal };
}

let host: ReturnType<typeof createHost> | undefined;
function getHost() {
	if (!host || host.signal.aborted) host = createHost();
	return host;
}

/** Warm the renderer after the solver route mounts; release it when the route unmounts. */
export function preparePenpaRenderer() {
	const warm = () => {
		getHost().ready.catch((error) => {
			if (error?.name !== 'AbortError')
				console.warn('Penpa prefetch failed:', error);
		});
	};
	let cancel: () => void;
	if (typeof window.requestIdleCallback === 'function') {
		const id = window.requestIdleCallback(warm, { timeout: 2000 });
		cancel = () => window.cancelIdleCallback(id);
	} else {
		const id = window.setTimeout(warm, 200);
		cancel = () => window.clearTimeout(id);
	}
	return () => {
		cancel();
		host?.dispose();
		host = undefined;
	};
}

export function renderPenpaScene(scene: PuzzleScene): Promise<RenderedDiagram> {
	return getHost().render(scene);
}
