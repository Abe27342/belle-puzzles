import type { CartesianGridGraph, GridFace } from '../graph/index.js';
import type { PolyominoRooms } from '../polyomino-rooms.js';
import {
	type FaceTile,
	type CartesianScene,
	type SceneMark,
	numericTile,
} from './scene.js';

/** Controls how a solved face-value model is displayed. */
export interface FaceSceneOptions<T extends number> {
	/**
	 * Maps a decoded face value to a diagram tile. Blank tiles emit no mark in the {@link CartesianScene}.
	 * When used with a face-value model, this mapping also supplies its default text glyphs.
	 * The model's `glyphs` option overrides only that text, not the tile.
	 * @default {@link numericTile} renders the decoded value itself as a number.
	 */
	tile?(value: T): FaceTile;
	/**
	 * Supplies the complete diagram tiles for each given face. These replace the
	 * solved tile and are drawn on the given layer; use multiple tiles for a
	 * composite clue such as a number on a shaded cell.
	 * @default No givens. Every face uses its solved tile on the answer layer.
	 */
	givens?: ReadonlyMap<GridFace, readonly FaceTile[]>;
	/**
	 * Adds marks at their supplied doubled-grid coordinates and layers without replacing
	 * any solved tile. The mark kind controls placement: for example, a `corner-number`
	 * draws a room product in the top-left corner of the face at its coordinates.
	 * @default No additional marks.
	 */
	clues?: readonly SceneMark[];
	/**
	 * Partitions this grid's faces into rooms. Each shared edge between different
	 * rooms gets one border mark on the given layer. The outer frame is implicit.
	 * @default No room partition; no room-border marks are added.
	 */
	rooms?: PolyominoRooms;
}

export function* cellRoomBorders(
	grid: CartesianGridGraph,
	rooms: PolyominoRooms
): Iterable<SceneMark> {
	for (const face of grid.faces()) {
		const [x, y] = face.center;
		for (const side of ['right', 'bottom'] as const) {
			const neighbor = side === 'right' ? face.right : face.down;
			if (neighbor.isInBounds() && !rooms.sameRoom(face, neighbor)) {
				yield {
					x,
					y,
					kind: 'border',
					side,
					layer: 'given',
				};
			}
		}
	}
}

export function createFaceSceneRenderer<T extends number>(
	grid: CartesianGridGraph,
	{ tile = numericTile, givens, rooms, clues = [] }: FaceSceneOptions<T>
) {
	const borders = rooms ? [...cellRoomBorders(grid, rooms)] : [];
	return (solution: ReadonlyMap<GridFace, T>): CartesianScene => {
		const marks = [...borders, ...clues];
		for (const [face, value] of solution) {
			const [x, y] = face.center;
			const given = givens?.get(face);
			const layer = given === undefined ? 'answer' : 'given';
			for (const mark of given ?? [tile(value)]) {
				if (mark.kind !== 'blank') {
					marks.push({ ...mark, x, y, layer });
				}
			}
		}
		return {
			type: 'square',
			faceWidth: grid.faceWidth,
			faceHeight: grid.faceHeight,
			marks,
		};
	};
}
