import type { CartesianGridGraph, GridEdge, Point } from './graph/index.js';
import type { FaceTile, PuzzleScene, SceneMark } from './scene.js';

export function givenAt(
	[x, y]: Point,
	tile: Exclude<FaceTile, { kind: 'blank' }>
): SceneMark {
	return { ...tile, x, y, layer: 'given' };
}

/** For region partitions, the frame is implicit; only draw interior dividers. */
export function createRegionSceneRenderer(
	grid: CartesianGridGraph,
	givens: readonly SceneMark[]
) {
	return (solution: ReadonlyMap<GridEdge, number>): PuzzleScene => {
		const marks = [...givens];
		for (const face of grid.faces()) {
			const [x, y] = face.coord();
			const edges = face.namedEdges;
			for (const side of ['right', 'bottom'] as const) {
				const edge = edges[side];
				if (!edge.isOnBoundary() && solution.get(edge) === 1) {
					marks.push({ kind: 'border', side, x, y, layer: 'answer' });
				}
			}
		}
		return {
			faceWidth: grid.faceWidth,
			faceHeight: grid.faceHeight,
			marks,
		};
	};
}
