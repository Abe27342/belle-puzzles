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

export interface FaceSceneOptions<T extends number> {
	/** By default each value is printed as a digit. */
	tile?(value: T): FaceTile;
	/** Given tiles use the question layer. A numbered shaded cell also gets a clue label. */
	givens?: Iterable<{ face: GridFace; value?: number }>;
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
		return {
			faceWidth: grid.faceWidth,
			faceHeight: grid.faceHeight,
			marks,
		};
	};
}
