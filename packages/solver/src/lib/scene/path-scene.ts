import type { GridEdge, CartesianGridGraph, GridFace } from '../graph/index.js';
import type { GridType } from '../grid/ast.js';
import type { Board, BoardFace, BoardGraphTypes } from '../grid/board.js';
import { createCellSceneRenderer } from './cell-scene.js';
import type { CellPathGraphTypes } from '../edge-value-model.js';
import type { PolyominoRooms } from '../polyomino-rooms.js';
import { cellRoomBorders } from './value-scene.js';
import {
	givenAt,
	squareScene,
	type FaceTile,
	type CartesianScene,
	type SceneMark,
	type CellTile,
} from './scene.js';

function renderActiveEdges<E, T extends 1 | 2>(
	grid: CartesianGridGraph,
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
		return squareScene(grid, marks);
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
		(edge, count) => squarePath(edge.primal, count)
	);
}

function squarePath(edge: GridEdge, count: 1 | 2): SceneMark {
	const [a, b] = edge.incidentFaces();
	return {
		kind: 'path',
		x: Math.min(a.center.x, b.center.x),
		y: Math.min(a.center.y, b.center.y),
		side: edge.isHorizontal ? 'bottom' : 'right',
		layer: 'answer',
		...(count === 2 && { double: true }),
	};
}

/**
 * Use for paths along grid lines, such as Slitherlink loops. Unlike room dividers,
 * active path segments are drawn even when they lie on the outer frame.
 */
export function createVertexPathSceneRenderer(
	grid: CartesianGridGraph,
	givens: readonly SceneMark[]
) {
	return renderActiveEdges<GridEdge, 1>(grid, givens, squareSide);
}

function squareSide(edge: GridEdge): SceneMark {
	const [x, y] = edge.vertices[0].center;
	return {
		kind: 'vertex-line',
		x,
		y,
		direction: edge.isHorizontal ? 'right' : 'down',
		layer: 'answer',
	};
}

export function renderBoardPath<G extends GridType>(
	board: Board<G>,
	clues: ReadonlyMap<BoardFace<G>, CellTile>,
	rooms: PolyominoRooms<BoardFace<G>> | undefined,
	placement: 'along' | 'across',
	active: ReadonlySet<BoardGraphTypes<G>['edge']>
) {
	return createCellSceneRenderer<G>(board, {
		*tiles(face) {
			const tile = clues.get(face);
			if (tile) {
				yield { tile, layer: 'given' };
			}
		},
		border: (a, b) =>
			rooms && !rooms.sameRoom(a, b) ? 'given' : undefined,
		path: {
			placement,
			active,
			squareMark: (edge) =>
				placement === 'along' ? squareSide(edge) : squarePath(edge, 1),
		},
	})();
}
