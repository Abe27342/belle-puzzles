import type { Context, Solver } from 'z3-solver';
import type { CartesianGraphTypes, GridEdge, GridFace } from './graph/index.js';
import {
	createValueModel,
	GridValueModelProps,
	ValueModel,
} from './value-model.js';

export type EdgeValueSolution<T extends number> = Map<GridEdge, T>;

export type EdgeValueModel<T extends number> = ValueModel<
	GridEdge,
	T,
	CartesianGraphTypes
>;

export interface EdgeValueOptions<T extends number> {
	values: readonly T[];
	/** Omit to display decoded numeric values. */
	glyphs?: {
		horizontal: Record<T, string>;
		vertical: Record<T, string>;
	};
}

export type EdgeIndicatorSolution = EdgeValueSolution<0 | 1>;

export interface EdgeIndicatorModel extends EdgeValueModel<0 | 1> {
	/**
	 * Classify each face of this grid against the closed loops in a decoded solution.
	 * A face is inside if a ray from its center crosses an odd number of active edges.
	 * The caller decides which side to shade; this does not impose loop constraints.
	 */
	classifyLoopFaces(
		solution: ReadonlyMap<GridEdge, 0 | 1>
	): Iterable<readonly [face: GridFace, inside: boolean]>;
}

/** Preset for puzzles uniquely determined by the presence or absence of edges. */
export function createEdgeIndicatorModel(
	context: Context<string>,
	solver: Solver<string>,
	props: GridValueModelProps
): EdgeIndicatorModel {
	const model = createEdgeValueModel(context, solver, props, {
		values: [0, 1] as const,
		glyphs: {
			horizontal: [' ', '-'],
			vertical: [' ', '|'],
		},
	});
	const { grid } = props;
	return {
		...model,
		*classifyLoopFaces(solution) {
			for (let y = 0; y < grid.faceHeight; y++) {
				let inside = false;
				for (let x = 0; x < grid.faceWidth; x++) {
					const face = grid.getFace([x, y]);
					if (solution.get(face.namedEdges.left) === 1)
						inside = !inside;
					yield [face, inside] as const;
				}
			}
		},
	};
}

/**
 * Create a model uniquely determined by finite integer values on cartesian grid edges.
 *
 * When those integers are indicator variables, use {@link createEdgeIndicatorModel} instead for ergonomics.
 */
export function createEdgeValueModel<const T extends number>(
	context: Context<string>,
	solver: Solver<string>,
	props: GridValueModelProps,
	options: EdgeValueOptions<T>
): EdgeValueModel<T> {
	const glyphs = options.glyphs;
	return createValueModel(context, solver, {
		keys: props.grid.edges(),
		values: options.values,
		output: props.output,
		bind: (output, edge, binding) => output.edges.set(edge, binding),
		name: (edge) => edge.toString(),
		glyphs:
			glyphs === undefined
				? undefined
				: (edge) => {
						return edge.isHorizontal
							? glyphs.horizontal
							: glyphs.vertical;
				  },
	});
}
