import type { Context, Solver } from 'z3-solver';
import type {
	CartesianGraphTypes,
	CartesianGridGraph,
	GridFace,
} from './graph/index.js';
import {
	createValueSceneRenderer,
	type ValueSceneOptions,
} from './scene/value-scene.js';
import { tileGlyph } from './scene/scene.js';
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

/** Record a given without letting a later clue overwrite a different value. */
export function setFixedFaceValue(
	givens: Map<GridFace, number>,
	face: GridFace,
	value: number
): void {
	const previous = givens.get(face);
	if (previous !== undefined && previous !== value) {
		throw new Error(
			`Conflicting givens at ${face.coord()}: ${previous} and ${value}`
		);
	}
	givens.set(face, value);
}

export interface FaceValueOptions<T extends number> {
	values: readonly T[];
	/**
	 * Fix each face's solution variable to the supplied number. A value outside
	 * the domain makes the puzzle unsatisfiable. Fixed faces render as numeric
	 * givens unless `scene.givens` supplies tiles for that face.
	 */
	fixedValues?: Iterable<readonly [GridFace, number]>;
	/**
	 * Overrides how decoded values appear in text output only; diagram tiles are unchanged.
	 * @default Uses the text glyph for `scene.tile(value)` if configured, otherwise the numeric value as text.
	 */
	glyphs?: Record<T, string>;
	bind?: ValueModelOptions<GridFace, T, CartesianGraphTypes>['bind'];
	/** Configures how solved face values, clues, and room borders appear in the diagram. */
	scene?: ValueSceneOptions<CartesianGridGraph, T>;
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
	let scene = options.scene;
	if (options.fixedValues) {
		const givens = new Map(scene?.givens);
		for (const [face, value] of options.fixedValues) {
			solver.add(model.variables.forceGet(face).eq(value));
			if (!givens.has(face)) {
				givens.set(face, value);
			}
		}
		scene = { ...scene, givens };
	}
	if (scene) {
		model.renderScene = createValueSceneRenderer(props.grid, scene);
	}
	return model;
}
