import * as React from 'react';
import type { PuzzleScene } from '@belle-puzzles/solver';
import { renderPenpaScene } from './penpaRenderer';

export type DiagramImage = { src: string; width: number; height: number };
export type DiagramState =
	| { status: 'idle' | 'rendering'; image?: DiagramImage }
	| { status: 'ready'; image: DiagramImage }
	| {
			status: 'failed';
			image?: DiagramImage;
			error: unknown;
			retry: () => void;
	  };

async function decodeDiagram(png: Blob) {
	const src = URL.createObjectURL(png);
	try {
		const image = new Image();
		image.src = src;
		await image.decode?.();
		return src;
	} catch (error) {
		URL.revokeObjectURL(src);
		throw error;
	}
}

// A paused preview keeps its last decoded image; a cleared scene releases it.
export function useDiagram(
	scene?: PuzzleScene,
	retainImage = false
): DiagramState {
	const [attempt, retry] = React.useReducer((n) => n + 1, 0);
	const request = React.useMemo(() => ({ scene, attempt }), [scene, attempt]);
	const [result, setResult] = React.useState<
		| { request: typeof request; image: DiagramImage }
		| { request: typeof request; error: unknown; image?: DiagramImage }
	>();
	const image = result?.image;

	React.useEffect(() => {
		if (image) {
			return () => URL.revokeObjectURL(image.src);
		}
	}, [image]);

	React.useEffect(() => {
		if (!retainImage) {
			setResult(undefined);
		}
		if (!request.scene) {
			return;
		}
		let cancelled = false;
		async function render(scene: PuzzleScene) {
			const { png, width, height } = await renderPenpaScene(scene);
			if (cancelled) {
				return;
			}
			const src = await decodeDiagram(png);
			if (cancelled) {
				URL.revokeObjectURL(src);
				return;
			}
			setResult({ request, image: { src, width, height } });
		}
		void render(request.scene).catch((error) => {
			if (!cancelled) {
				setResult((previous) => ({
					request,
					error,
					image: previous?.image,
				}));
			}
		});
		return () => {
			cancelled = true;
		};
	}, [request, retainImage]);

	if (result?.request !== request) {
		return {
			status: scene ? 'rendering' : 'idle',
			image: retainImage ? image : undefined,
		};
	}
	return 'error' in result
		? { status: 'failed', image, error: result.error, retry }
		: { status: 'ready', image: result.image };
}
