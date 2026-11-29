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

/**
 * Render a {@link PuzzleScene} using Penpa in a hidden iframe.
 * @param scene The puzzle scene to render.
 * @returns The PNG and its intended display dimensions in CSS pixels.
 */
export async function renderPenpaScene(
	scene: PuzzleScene
): Promise<RenderedDiagram> {
	const frame = document.createElement('iframe');
	frame.hidden = true;
	frame.title = 'Penpa diagram renderer';
	frame.src = '/solver-assets/penpa/host.html';
	let timeout: number;
	try {
		return await new Promise<RenderedDiagram>((resolve, reject) => {
			timeout = window.setTimeout(
				() => reject(new Error('Penpa renderer timed out.')),
				30_000
			);
			frame.onerror = () =>
				reject(new Error('Cannot load Penpa renderer.'));
			frame.onload = async () => {
				try {
					const host = frame.contentWindow as RendererWindow | null;
					if (!host?.renderScene)
						throw new Error('Penpa renderer unavailable.');
					const { png, width, height } = await host.renderScene(
						scene,
						window.devicePixelRatio
					);
					resolve({
						png: new Blob([png], { type: 'image/png' }),
						width,
						height,
					});
				} catch (error) {
					reject(error);
				}
			};
			document.body.appendChild(frame);
		});
	} finally {
		window.clearTimeout(timeout);
		frame.onload = frame.onerror = null;
		frame.remove();
	}
}
