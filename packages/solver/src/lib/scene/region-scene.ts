import type { CartesianGridGraph, GridEdge } from '../graph/index.js';
import type { CartesianScene, SceneMark } from './scene.js';

/**
 * Use for region puzzles like Shikaku, where a solved edge separates two rooms.
 * Only interior dividers are drawn; the grid frame supplies the outer boundary.
 */
export function createRegionSceneRenderer(
	grid: CartesianGridGraph,
	givens: readonly SceneMark[]
) {
	return (solution?: ReadonlyMap<GridEdge, number>): CartesianScene => {
		const marks = [...givens];
		const scene: CartesianScene = {
			type: 'square',
			faceWidth: grid.faceWidth,
			faceHeight: grid.faceHeight,
			marks,
		};
		if (!solution) {
			return scene;
		}
		for (const face of grid.faces()) {
			const [x, y] = face.center;
			const edges = face.namedEdges;
			for (const side of ['right', 'bottom'] as const) {
				const edge = edges[side];
				if (!edge.isOnBoundary() && solution.get(edge) === 1) {
					marks.push({ kind: 'border', side, x, y, layer: 'answer' });
				}
			}
		}
		return scene;
	};
}
