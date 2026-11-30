import type { Context, Solver } from 'z3-solver';
import type { CartesianGraphTypes, GridFace } from './graph/index.js';
import {
	createFaceSceneRenderer,
	type FaceSceneOptions,
} from './scene/face-scene.js';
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

export interface FaceValueOptions<T extends number> {
	values: readonly T[];
	/** Omit to display decoded numeric values. */
	glyphs?: Record<T, string>;
	bind?: ValueModelOptions<GridFace, T, CartesianGraphTypes>['bind'];
	/** Opt into diagram output. The same tile mapping supplies the default text glyphs. */
	scene?: FaceSceneOptions<T>;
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
