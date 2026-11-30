import type {
	CartesianGridGraph,
	GridEdge,
	GridVertex,
} from '../graph/index.js';
import {
	givenAt,
	type FaceTile,
	type PuzzleScene,
	type SceneMark,
} from './scene.js';

function renderActiveEdges<T extends 1 | 2>(
	{ faceWidth, faceHeight }: Pick<PuzzleScene, 'faceWidth' | 'faceHeight'>,
	givens: readonly SceneMark[],
	segment: (edge: GridEdge, count: T) => SceneMark
) {
	return (solution: ReadonlyMap<GridEdge, 0 | T>): PuzzleScene => {
		const marks = [...givens];
		for (const [edge, count] of solution) {
			if (count !== 0) marks.push(segment(edge, count));
		}
		return { faceWidth, faceHeight, marks };
	};
}

/**
 * Use for paths through cell centers, such as Masyu loops or Hashi bridges.
 * Each solver vertex is displayed as a cell; an edge value of 2 draws a double segment.
 */
export function createCellPathSceneRenderer(
	grid: CartesianGridGraph,
	clues: readonly (readonly [
		GridVertex,
		Extract<FaceTile, { kind: 'number' | 'circle' }>
	])[]
) {
	return renderActiveEdges<1 | 2>(
		{ faceWidth: grid.vertexWidth, faceHeight: grid.vertexHeight },
		clues.map(([vertex, tile]) => givenAt(vertex.center.add([1, 1]), tile)),
		(edge, count) => {
			const [x, y] = edge.vertices[0].center.add([1, 1]);
			return {
				kind: 'path',
				x,
				y,
				side: edge.isHorizontal ? 'right' : 'bottom',
				layer: 'answer',
				...(count === 2 && { double: true }),
			};
		}
	);
}

/**
 * Use for paths along grid lines, such as Slitherlink loops. Unlike room dividers,
 * active path segments are drawn even when they lie on the outer frame.
 */
export function createVertexPathSceneRenderer(
	grid: CartesianGridGraph,
	givens: readonly SceneMark[]
) {
	return renderActiveEdges<1>(grid, givens, (edge) => {
		const [x, y] = edge.vertices[0].center;
		return {
			kind: 'vertex-line',
			x,
			y,
			direction: edge.isHorizontal ? 'right' : 'down',
			layer: 'answer',
		};
	});
}
