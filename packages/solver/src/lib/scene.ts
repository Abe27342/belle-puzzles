import type { CartesianGridGraph, GridFace } from './graph/index.js';
import type { PolyominoRooms } from './polyomino-rooms.js';

export type FaceTile =
	| { kind: 'blank' }
	| { kind: 'number'; value: number }
	| { kind: 'shade' }
	| { kind: 'triangle'; corner: 'NW' | 'NE' | 'SW' | 'SE' };

/** Zero-based cell coordinates; a triangle's corner is its shaded right angle. */
export type SceneMark = {
	x: number;
	y: number;
	layer: 'given' | 'answer';
} & (
	| Exclude<FaceTile, { kind: 'blank' }>
	| { kind: 'border'; side: 'right' | 'bottom' }
);

/** Plain data transferable from the solver worker; the square grid is implicit. */
export interface PuzzleScene {
	width: number;
	height: number;
	marks: SceneMark[];
}

export interface FaceSceneOptions<T extends number> {
	/** By default each value is printed as a digit. */
	tile?(value: T): FaceTile;
	/** Given tiles use the question layer. A numbered shaded cell also gets a clue label. */
	givens?: Iterable<{ face: GridFace; value?: number }>;
	rooms?: PolyominoRooms;
}

export function tileGlyph(tile: FaceTile): string {
	switch (tile.kind) {
		case 'number':
			return String(tile.value);
		case 'shade':
			return '■';
		case 'blank':
			return '□';
		case 'triangle':
			return { NW: '◤', NE: '◥', SW: '◣', SE: '◢' }[tile.corner];
	}
}

export function numericTile(value: number): FaceTile {
	return { kind: 'number', value };
}

export function createFaceSceneRenderer<T extends number>(
	grid: CartesianGridGraph,
	{ tile = numericTile, givens = [], rooms }: FaceSceneOptions<T>
) {
	const clues = new Map(
		Array.from(givens, ({ face, value }) => [face, value])
	);
	const borders: SceneMark[] = [];
	if (rooms) {
		for (const face of grid.faces()) {
			const [x, y] = face.coord();
			for (const side of ['right', 'bottom'] as const) {
				const neighbor = side === 'right' ? face.right : face.down;
				if (neighbor.isInBounds() && !rooms.sameRoom(face, neighbor)) {
					borders.push({
						x,
						y,
						kind: 'border',
						side,
						layer: 'given',
					});
				}
			}
		}
	}
	return (solution: ReadonlyMap<GridFace, T>): PuzzleScene => {
		const marks = [...borders];
		for (const [face, value] of solution) {
			const [x, y] = face.coord();
			const mark = tile(value);
			const layer = clues.has(face) ? 'given' : 'answer';
			if (mark.kind !== 'blank') marks.push({ ...mark, x, y, layer });
			const clue = clues.get(face);
			if (mark.kind === 'shade' && clue !== undefined) {
				marks.push({
					kind: 'number',
					x,
					y,
					layer: 'given',
					value: clue,
				});
			}
		}
		return { width: grid.faceWidth, height: grid.faceHeight, marks };
	};
}
