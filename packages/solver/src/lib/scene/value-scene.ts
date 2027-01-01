import type { CartesianGridGraph, GridFace } from '../graph/cartesian-grid.js';
import type { Board, BoardFace } from '../grid/board.js';
import type { GridType } from '../grid/ast.js';
import type { PolyominoRooms } from '../polyomino-rooms.js';
import {
	createCellSceneRenderer,
	type CellSceneOptions,
	type BoardTile,
} from './cell-scene.js';
import { numericTile, type CellTile, type FaceTile } from './scene.js';

type Values<G extends GridType, T> = ReadonlyMap<BoardFace<G>, T>;

/** Keep clues on the parsed board's faces until the renderer places both layers. */
export type CellGivens<G extends GridType = 'square'> = Pick<
	ValueSceneOptions<G>,
	'givens' | 'clues' | 'rooms' | 'marks'
>;

export function renderCellGivens<G extends GridType>(
	board: Board<G>,
	cellGivens: CellGivens<G>
) {
	return createValueSceneRenderer(board, cellGivens)();
}

export function wallClues<F>(walls: ReadonlyMap<F, number | null>) {
	const clues = new Map<F, CellTile[]>();
	for (const [face, count] of walls) {
		const wall: CellTile[] = [{ kind: 'shade' }];
		if (count !== null) {
			wall.push(numericTile(count));
		}
		clues.set(face, wall);
	}
	return clues;
}

export function cornerClues(
	clues: Iterable<{ face: GridFace; value: number }>
) {
	const tiles = new Map<GridFace, FaceTile[]>();
	for (const { face, value } of clues) {
		tiles.set(face, [{ kind: 'corner-number', value }]);
	}
	return tiles;
}

/** Display values keyed by the board's canonical faces. */
export interface ValueSceneOptions<
	G extends GridType,
	T extends number = number
> {
	/** Defaults to a number. Face value models also use this tile's default text glyph. */
	tile?(value: T): BoardTile<G>;
	/** Replace the answer with a number or a complete set of given tiles. */
	givens?: Values<G, number | readonly BoardTile<G>[]>;
	/** Draw these given tiles in addition to the answer, even on cells without variables. */
	clues?: Values<G, readonly BoardTile<G>[]>;
	/** Draw given borders between rooms, taking precedence over solution borders. */
	rooms?: PolyominoRooms<BoardFace<G>>;
	border?: CellSceneOptions<G, Values<G, T> | undefined>['border'];
	/** Cartesian overlays not attached to cells. */
	marks?: CellSceneOptions<G>['marks'];
}

/** Call the renderer without a solution to preview givens, clues and room borders. */
export function createValueSceneRenderer<
	G extends GridType,
	T extends number = number
>(
	board: Board<G>,
	{
		tile = numericTile,
		givens,
		clues,
		rooms,
		marks,
		border,
	}: ValueSceneOptions<G, T> = {}
) {
	const render = createCellSceneRenderer<G, Values<G, T> | undefined>(board, {
		marks,
		*tiles(face, solution) {
			for (const clue of clues?.get(face) ?? []) {
				yield { tile: clue, layer: 'given' };
			}
			const given = givens?.get(face);
			if (typeof given === 'number') {
				yield { tile: numericTile(given), layer: 'given' };
			} else if (given !== undefined) {
				for (const mark of given) {
					yield { tile: mark, layer: 'given' };
				}
			} else {
				const value = solution?.get(face);
				if (value !== undefined) {
					yield { tile: tile(value), layer: 'answer' };
				}
			}
		},
		border: rooms
			? (a, b, solution) =>
					rooms.sameRoom(a, b) ? border?.(a, b, solution) : 'given'
			: border,
	});
	return (solution?: Values<G, T>) => render(solution);
}

/** Room borders for puzzles that compose their own paths or add gutters. */
export function cellRoomBorders(
	grid: CartesianGridGraph,
	rooms: PolyominoRooms
) {
	return createValueSceneRenderer(
		{ gridType: 'square', graph: grid },
		{ rooms }
	)().marks;
}
