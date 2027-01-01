import type { CartesianGridGraph, GridEdge, GridFace } from '../graph/index.js';
import type { CellPathGraphTypes } from '../edge-value-model.js';
import type { PolyominoRooms } from '../polyomino-rooms.js';
import { cellRoomBorders } from './value-scene.js';
import {
	givenAt,
	type FaceTile,
	type CartesianScene,
	type SceneMark,
} from './scene.js';

function renderActiveEdges<E, T extends 1 | 2>(
	{ faceWidth, faceHeight }: Pick<CartesianScene, 'faceWidth' | 'faceHeight'>,
	givens: readonly SceneMark[],
	segment: (edge: E, count: T) => SceneMark
) {
	return (solution?: ReadonlyMap<E, 0 | T>): CartesianScene => {
		const marks = [...givens];
		for (const [edge, count] of solution ?? []) {
			if (count !== 0) {
				marks.push(segment(edge, count));
			}
		}
		return { type: 'square', faceWidth, faceHeight, marks };
	};
}

/**
 * Use for paths through cell centers, such as Masyu loops or Hashi bridges.
 * Each dual edge joins two faces; an edge value of 2 draws a double segment.
 */
export function createCellPathSceneRenderer(
	grid: CartesianGridGraph,
	clues: readonly (readonly [
		GridFace,
		Exclude<FaceTile, { kind: 'blank' }>
	])[],
	rooms?: PolyominoRooms
) {
	const givens = clues.map(([face, tile]) => givenAt(face.center, tile));
	if (rooms) {
		givens.push(...cellRoomBorders(grid, rooms));
	}
	return renderActiveEdges<CellPathGraphTypes['edge'], 1 | 2>(
		grid,
		givens,
		(edge, count) => {
			const [a, b] = edge.vertices;
			const x = Math.min(a.primal.center.x, b.primal.center.x);
			const y = Math.min(a.primal.center.y, b.primal.center.y);
			return {
				kind: 'path',
				x,
				y,
				side: edge.primal.isHorizontal ? 'bottom' : 'right',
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
	return renderActiveEdges<GridEdge, 1>(grid, givens, (edge) => {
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
