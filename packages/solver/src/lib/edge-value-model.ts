import type { Bool, Context, Solver } from 'z3-solver';
import { createGraphOutput, variable } from './graph-output.js';
import type {
	BuiltPuzzle,
	ContextExtended,
	GraphConstraintExtensions,
} from './puzzle.js';
import { createForceGetMap, type ForceGetMap } from './utils.js';
import {
	DualGraph,
	type DualGraphTypes,
	type CartesianGraphTypes,
	type GridEdge,
	type GridFace,
} from './graph/index.js';
import {
	createValueModel,
	GridValueModelProps,
	ValueModel,
} from './value-model.js';

export type EdgeValueSolution<T extends number> = Map<GridEdge, T>;

interface EdgeModelProps<S> extends GridValueModelProps {
	readonly sceneRenderer?: BuiltPuzzle<CartesianGraphTypes, S>['renderScene'];
}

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

export type CellPathGraphTypes = DualGraphTypes<CartesianGraphTypes>;
export type CellPathSolution<T extends number = 0 | 1> = Map<
	CellPathGraphTypes['edge'],
	T
>;
export interface CellPathModel<T extends number = 0 | 1>
	extends ValueModel<CellPathGraphTypes['edge'], T, CartesianGraphTypes> {
	dual: DualGraph<CartesianGraphTypes>;
	constraints: GraphConstraintExtensions<CellPathGraphTypes, string>;
}

/** A path between cell centers crosses a shared primal edge at right angles. */
export function createCellPathModel<const T extends 0 | 1 | 2>(
	context: ContextExtended<string>,
	solver: Solver<string>,
	props: EdgeModelProps<CellPathSolution<NoInfer<T>>>,
	values: readonly T[]
): CellPathModel<T> {
	const dual = new DualGraph<CartesianGraphTypes>(props.grid);
	const model = createValueModel<
		CellPathGraphTypes['edge'],
		T,
		CartesianGraphTypes
	>(context, solver, {
		keys: dual.edges(),
		values,
		output: props.output,
		name: (edge) => `path_${edge.primal}`,
		bind: (output, edge, binding) => output.edges.set(edge.primal, binding),
		glyphs: (edge) =>
			edge.primal.isHorizontal ? [' ', '|', '‖'] : [' ', '-', '='],
	});
	return {
		...model,
		renderScene: props.sceneRenderer,
		dual,
		constraints: context.graphConstraints<CellPathGraphTypes>(dual),
	};
}

export interface BooleanEdgeModel
	extends BuiltPuzzle<CartesianGraphTypes, EdgeIndicatorSolution>,
		LoopFaceClassifier {
	variables: ForceGetMap<GridEdge, Bool<string>>;
}

export type EdgeIndicatorModel = EdgeValueModel<0 | 1> & LoopFaceClassifier;

interface LoopFaceClassifier {
	/**
	 * Classify each face of this grid against the closed loops in a decoded solution.
	 * A face is inside if a ray from its center crosses an odd number of active edges.
	 * The caller decides which side to shade; this does not impose loop constraints.
	 */
	classifyLoopFaces(
		solution: ReadonlyMap<GridEdge, 0 | 1>
	): Iterable<readonly [face: GridFace, inside: boolean]>;
}

/**
 * Boolean edge variables, decoded to 0 or 1 for solution consumers.
 *
 * Using this over indicator variables can be faster for certain types of puzzles,
 * depending on the constraints. This tends to be more dramatic the closer to true boolean logic
 * the constraints are.
 */
export function createBooleanEdgeModel(
	context: Context<string>,
	props: EdgeModelProps<EdgeIndicatorSolution>
): BooleanEdgeModel {
	const { grid } = props;
	const variables = createForceGetMap<GridEdge, Bool<string>>();
	const output = createGraphOutput<CartesianGraphTypes>(props.output);
	for (const edge of grid.edges()) {
		const enabled = context.Bool.const(edge.toString());
		variables.set(edge, enabled);
		output.edges.set(
			edge,
			variable(enabled, context.isTrue, (active) =>
				active ? (edge.isHorizontal ? '-' : '|') : ' '
			)
		);
	}
	return {
		variables,
		output,
		renderScene: props.sceneRenderer,
		classifyLoopFaces: createLoopFaceClassifier(grid),
		keyAssignments: [...variables.values()],
		decodeSolution(model) {
			return new Map(
				Array.from(variables, ([edge, enabled]) => [
					edge,
					context.isTrue(model.eval(enabled, true)) ? 1 : 0,
				])
			);
		},
	};
}

/** Integer indicators for constraints that use arithmetic edge values. */
export function createEdgeIndicatorModel(
	context: Context<string>,
	solver: Solver<string>,
	props: EdgeModelProps<EdgeIndicatorSolution>
): EdgeIndicatorModel {
	const model = createEdgeValueModel(context, solver, props, {
		values: [0, 1] as const,
		glyphs: {
			horizontal: [' ', '-'],
			vertical: [' ', '|'],
		},
	});
	return {
		...model,
		classifyLoopFaces: createLoopFaceClassifier(props.grid),
	};
}

function createLoopFaceClassifier(
	grid: GridValueModelProps['grid']
): LoopFaceClassifier['classifyLoopFaces'] {
	return function* (solution) {
		const { minX, minY, maxX, maxY } = grid.bounds;
		for (let y = minY; y <= maxY; y++) {
			let inside = false;
			for (let x = minX; x <= maxX; x++) {
				const face = grid.getFace([x, y]);
				if (solution.get(face.namedEdges.left) === 1) {
					inside = !inside;
				}
				if (face.isInBounds()) {
					yield [face, inside] as const;
				}
			}
		}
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
	props: EdgeModelProps<EdgeValueSolution<NoInfer<T>>>,
	options: EdgeValueOptions<T>
): EdgeValueModel<T> {
	const glyphs = options.glyphs;
	const model = createValueModel<GridEdge, T, CartesianGraphTypes>(
		context,
		solver,
		{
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
		}
	);
	model.renderScene = props.sceneRenderer;
	return model;
}
