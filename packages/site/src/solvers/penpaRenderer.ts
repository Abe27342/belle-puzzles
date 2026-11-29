import type { PuzzleScene } from '@belle-puzzles/solver';

type RendererWindow = Window & {
	renderScene?: (scene: PuzzleScene) => Promise<Blob>;
};

/**
 * Render a {@link PuzzleScene} using Penpa in a hidden iframe.
 * @param scene The puzzle scene to render.
 * @returns (asynchronously) a PNG blob of the rendered scene.
 */
export async function renderPenpaScene(scene: PuzzleScene): Promise<Blob> {
	const frame = document.createElement('iframe');
	frame.hidden = true;
	frame.title = 'Penpa diagram renderer';
	frame.src = '/solver-assets/penpa/host.html';
	let timeout: number;
	try {
		return await new Promise<Blob>((resolve, reject) => {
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
					const png = await host.renderScene(scene);
					resolve(new Blob([png], { type: 'image/png' }));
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
