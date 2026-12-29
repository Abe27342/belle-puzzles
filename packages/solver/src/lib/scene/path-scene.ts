import type {
	CartesianGridGraph,
	GridEdge,
	GridVertex,
} from '../graph/index.js';
import type { PolyominoRooms } from '../polyomino-rooms.js';
import {
	givenAt,
	type FaceTile,
	type CartesianScene,
	type SceneMark,
} from './scene.js';

function renderActiveEdges<T extends 1 | 2>(
	{ faceWidth, faceHeight }: Pick<CartesianScene, 'faceWidth' | 'faceHeight'>,
	givens: readonly SceneMark[],
	segment: (edge: GridEdge, count: T) => SceneMark
) {
	return (solution: ReadonlyMap<GridEdge, 0 | T>): CartesianScene => {
		const marks = [...givens];
		for (const [edge, count] of solution) {
			if (count !== 0) {
				marks.push(segment(edge, count));
			}
		}
		return { type: 'square', faceWidth, faceHeight, marks };
	};
}

/** Room dividers for grids whose vertices represent displayed cells. */
export function* cellRoomBorders(
	grid: CartesianGridGraph,
	rooms: PolyominoRooms<GridVertex>
): Iterable<SceneMark> {
	for (const edge of grid.edges()) {
		const [a, b] = edge.vertices;
		if (rooms.sameRoom(a, b)) {
			continue;
		}
		const [x, y] = a.center.add([1, 1]);
		yield {
			kind: 'border',
			side: edge.isHorizontal ? 'right' : 'bottom',
			x,
			y,
			layer: 'given',
		};
	}
}

/**
 * Use for paths through cell centers, such as Masyu loops or Hashi bridges.
 * Each solver vertex is displayed as a cell; an edge value of 2 draws a double segment.
 */
export function createCellPathSceneRenderer(
	grid: CartesianGridGraph,
	clues: readonly (readonly [
		GridVertex,
		Extract<FaceTile, { kind: 'number' | 'circle' | 'corner-number' }>
	])[],
	rooms?: PolyominoRooms<GridVertex>
) {
	const givens = clues.map(([vertex, tile]) =>
		givenAt(vertex.center.add([1, 1]), tile)
	);
	if (rooms) {
		givens.push(...cellRoomBorders(grid, rooms));
	}
	return renderActiveEdges<1 | 2>(
		{ faceWidth: grid.vertexWidth, faceHeight: grid.vertexHeight },
		givens,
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
