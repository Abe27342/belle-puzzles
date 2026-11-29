import type { Context, Solver } from 'z3-solver';
import type {
	CartesianGraphTypes,
	CartesianGridGraph,
	GridFace,
} from './graph/index.js';
import type { PolyominoRooms } from './polyomino-rooms.js';
import {
	type FaceTile,
	type PuzzleScene,
	type SceneMark,
	numericTile,
	tileGlyph,
} from './scene.js';
import {
	createValueModel,
	GridValueModelProps,
	ValueModel,
	ValueModelOptions,
} from './value-model.js';

export type FaceValueSolution<T extends number> = Map<GridFace, T>;

export type FaceValueModel<T extends number> = ValueModel<
	GridFace,
	T,
	CartesianGraphTypes
>;

export interface FaceValueOptions<T extends number> {
	values: readonly T[];
	/** Omit to display decoded numeric values. */
	glyphs?: Record<T, string>;
	bind?: ValueModelOptions<GridFace, T, CartesianGraphTypes>['bind'];
	/** Opt into diagram output. The same tile mapping supplies the default text glyphs. */
	scene?: FaceSceneOptions<T>;
}

/** Controls how a solved face-value model is displayed. */
export interface FaceSceneOptions<T extends number> {
	/**
	 * Maps a decoded face value to its tile. Blank tiles do not emit a mark in the {@link PuzzleScene}.
	 * The tile also determines the text glyph unless `glyphs` is supplied.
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
	/** Additional clues, such as room products, which do not replace the solved tile. */
	clues?: readonly SceneMark[];
	/**
	 * Partitions this grid's faces into rooms. Each shared edge between different
	 * rooms gets one border mark on the given layer. The outer frame is implicit.
	 * @default No room partition; no room-border marks are added.
	 */
	rooms?: PolyominoRooms;
}

/**
 * Create a model uniquely determined by finite integer values on grid faces.
 */
export function createFaceValueModel<const T extends number>(
	context: Context<string>,
	solver: Solver<string>,
	props: GridValueModelProps,
	options: FaceValueOptions<T>
): FaceValueModel<T> {
	const tile = options.scene?.tile;
	const glyphs =
		options.glyphs ??
		(tile &&
			(Object.fromEntries(
				options.values.map((value) => [value, tileGlyph(tile(value))])
			) as Record<T, string>));
	const model = createValueModel<GridFace, T, CartesianGraphTypes>(
		context,
		solver,
		{
			keys: props.grid.faces(),
			values: options.values,
			output: props.output,
			bind:
				options.bind ??
				((output, face, binding) => output.faces.set(face, binding)),
			name: (face) => `f_${face}`,
			glyphs: glyphs === undefined ? undefined : () => glyphs,
		}
	);
	if (options.scene)
		model.renderScene = createFaceSceneRenderer(props.grid, options.scene);
	return model;
}

export function createFaceSceneRenderer<T extends number>(
	grid: CartesianGridGraph,
	{ tile = numericTile, givens, rooms, clues = [] }: FaceSceneOptions<T>
) {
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
		const marks = [...borders, ...clues];
		for (const [face, value] of solution) {
			const [x, y] = face.coord();
			const given = givens?.get(face);
			const layer = given === undefined ? 'answer' : 'given';
			for (const mark of given ?? [tile(value)]) {
				if (mark.kind !== 'blank') marks.push({ ...mark, x, y, layer });
			}
		}
		return {
			faceWidth: grid.faceWidth,
			faceHeight: grid.faceHeight,
			marks,
		};
	};
}
