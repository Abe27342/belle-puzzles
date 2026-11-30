import type {
	CartesianGridGraph,
	GridEdge,
	GridVertex,
} from '../graph/index.js';
import type { FaceTile, PuzzleScene, SceneMark } from './scene.js';

/** In path puzzles each solver vertex is displayed at the center of a cell. */
export function createPathSceneRenderer(
	grid: CartesianGridGraph,
	clues: readonly (readonly [
		GridVertex,
		Extract<FaceTile, { kind: 'number' | 'circle' }>
	])[]
) {
	const givens: SceneMark[] = clues.map(([vertex, tile]) => {
		const [x, y] = vertex.center.add([1, 1]);
		return { ...tile, x, y, layer: 'given' };
	});
	return (solution: ReadonlyMap<GridEdge, 0 | 1 | 2>): PuzzleScene => {
		const marks = [...givens];
		for (const [edge, count] of solution) {
			if (count === 0) continue;
			const [x, y] = edge.vertices[0].center.add([1, 1]);
			marks.push({
				kind: 'path',
				x,
				y,
				side: edge.isHorizontal ? 'right' : 'bottom',
				layer: 'answer',
				...(count === 2 && { double: true }),
			});
		}
		return {
			faceWidth: grid.vertexWidth,
			faceHeight: grid.vertexHeight,
			marks,
		};
	};
}
