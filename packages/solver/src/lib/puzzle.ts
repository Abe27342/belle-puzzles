import type { Solver, Context, Expr, Model, Arith, Bool } from 'z3-solver';
import type { GraphOutput, GraphDisplay } from './graph-output.js';
import type { PuzzleScene } from './scene/scene.js';
import { ForceGetMap } from './utils.js';
import {
	CartesianGraphTypes,
	CartesianGridGraph,
	ConcreteGraphTypes,
	GridFace,
	GridVertex,
	HasNeighbors,
	PlanarGraph,
	Vector,
} from './graph/index.js';

export interface PuzzleDefinition<TSolution> {
	build(
		context: ContextExtended<string>,
		solver: Solver<string>
	): PuzzleModel<TSolution>;
}

/**
 * Extended interface for declaring constraints. Fixes some ergonomics issues with the base z3 libraries
 */
export interface ContextExtended<Name extends string> extends Context<Name> {
	solver: Solver<Name>;

	/**
	 * Like `Context<Name>.And`, but works on arrays.
	 * @returns
	 */
	All: (arr: Bool<Name>[]) => Bool<Name>;

	/**
	 * Like `AtLeast(arr, 1)`, but works on arrays.
	 * @returns
	 */
	Some: (arr: Bool<Name>[]) => Bool<Name>;

	/**
	 * Creates a constraint that enforces all elements in the array to be false.
	 *
	 * @returns A boolean expression representing the constraint.
	 */
	None: (arr: Bool<Name>[]) => Bool<Name>;
	/**
	 * Creates a constraint that enforces the variable `a` to be within the bounds `[b, c]`.
	 *
	 * @param a The arithmetic variable to be bounded.
	 * @param b The lower bound.
	 * @param c The upper bound.
	 * @returns An arithmetic expression representing the bounded constraint.
	 */
	Bound: (a: Arith<Name>, b: number, c: number) => Bool<Name>;

	/**
	 * Shorthand for enforcing that exactly `k` of the boolean expressions in `args` are true.
	 * Counts outside 0 through args.length are unsatisfiable.
	 */
	Exactly: (args: Bool<Name>[], k: number) => Bool<Name>;

	/**
	 * Like `Sum`, but doesn't require spreading or a nonempty first argument type.
	 */
	SumArray: (arr: Arith<Name>[]) => Arith<Name>;

	In: (a: Arith<Name>, arr: Iterable<number>) => Bool<Name>;

	/**
	 * Constant expression representing the numeric value zero.
	 */
	zero: Arith<Name>;

	/**
	 * Constant expression representing the boolean value false.
	 */
	off: Bool<Name>;

	/**
	 * Constant expression representing the boolean value true.
	 */
	on: Bool<Name>;

	/**
	 * Create an integer variable for each key in some iterable, and return a {@link ForceGetMap} for the result.
	 *
	 * Integers can be optionally constrained to a minimum/maximum, inclusive on both ends.
	 */
	ints: <TKey>(
		keys: Iterable<TKey>,
		options?: Partial<{ min: number; max: number; name: string }>
	) => ForceGetMap<TKey, Arith<Name>>;

	/**
	 * Like {@link ints}, but creates indicator variables that are constrained to be 0 or 1.
	 *
	 * If numeric values are not required, consider using {@link bools} instead.
	 */
	indicators: <TKey>(
		keys: Iterable<TKey>,
		options?: Partial<{ name: string }>
	) => ForceGetMap<TKey, Arith<Name>>;

	/** Create a fresh Boolean indicator per key, without integer domain constraints. */
	bools: <TKey>(
		keys: Iterable<TKey>,
		options?: { name?: string }
	) => ForceGetMap<TKey, Bool<Name>>;

	/**
	 * Expressions for constraints and expressions related to a planar graph structure.
	 */
	graphConstraints: <TConcrete extends ConcreteGraphTypes<TConcrete>>(
		graph: PlanarGraph<TConcrete>
	) => GraphConstraintExtensions<TConcrete, Name>;

	gridConstraints: (
		grid: CartesianGridGraph
	) => GridConstraintExtensions<Name>;
}

export interface GridConstraintExtensions<Name extends string> {
	/** In-bounds orthogonal and diagonal steps for {@link GraphConstraintExtensions.isConnected}. */
	eightNeighbors<T extends GridFace | GridVertex>(cell: {
		translate(direction: Vector): T;
	}): Iterable<{ neighbor: T }>;

	/** No complete 2x2 block may have all four cells satisfy the predicate. */
	noTwoByTwoSatisfies<T extends 'face' | 'vertex'>(
		type: T,
		predicate: (cell: CartesianGraphTypes[T]) => Bool<Name>
	): Bool<Name>;
}

export interface GraphConstraintExtensions<
	TConcrete extends ConcreteGraphTypes<TConcrete>,
	Name extends string
> {
	/**
	 * Given a set of value variables with some underlying topology (expressed via {@link HasNeighbors}),
	 * returns a constraint that enforces all enabled variables form a single connected component.
	 *
	 * The specific constraints used force the existence of a function f: V(G) => { -1, 0, 1, 2, ..., |V(G)| } such that:
	 * - f(v) >= 0 iff vertex v is enabled.
	 * - Exactly one vertex has f(v) = 0.
	 * - For each vertex v with f(v) > 0, there exists an adjacent vertex u with f(u) < f(v) and f(u) != -1.
	 *
	 * Intuitively, when a graph has a single connected component, this is possible to achieve by an algorithm like:
	 * - Assign all disabled vertices -1
	 * - Pick an arbitrary enabled vertex and assign it 0
	 * - Flow outward from already assigned vertices via BFS, assign each newly reached vertex the next available smallest number
	 *
	 * And when a graph has more than one connected component, at least one of those components does not contain a vertex with f(v) = 0,
	 * which means its minimum assignment from f will be greater than 0, and therefore cannot satisfy constraint 3.
	 *
	 * For details, see this paper:
	 * https://www.cs.ru.nl/bachelors-theses/2021/Gerhard_van_der_Knijff___1006946___Solving_and_generating_puzzles_with_a_connectivity_constraint.pdf
	 *
	 * @param valueVariables - A map from vertices to their corresponding solver variables.
	 * @param good - A predicate that determines whether a vertex is enabled from its variable.
	 * @param minimalEnabledVariables - Optional root candidates, at least one of which must be enabled.
	 * If omitted, any vertex can be the root. In either case the enabled component must be nonempty.
	 * @param neighbors - Candidate steps toward the root, optionally guarded by a condition dependent on solution variables ("when").
	 * Defaults to the node's ordinary neighbors. For undirected connectivity, supply both directions of each link.
	 * @remarks
	 * The graph these constraints operate on does not need to conceptually align with the graph the rest of the puzzle generally uses.
	 *
	 * E.g. closed-loop puzzles frequently use edge indicator variables, which results in this function operating on the {@link https://en.wikipedia.org/wiki/Line_graph | line graph}
	 * (such that "vertex" variable naming in the code below actually refers to edges in the original puzzle graph).
	 */
	isConnected: <T extends HasNeighbors<T>, TVar = Arith<Name>>(
		valueVariables: ForceGetMap<T, TVar>,
		good: (v: TVar) => Bool<Name>,
		minimalEnabledVariables?: Iterable<T>,
		neighbors?: (v: T) => Iterable<{ neighbor: T; when?: Bool<Name> }>
	) => Bool<Name>;

	/**
	 * Like {@link GraphConstraintExtensions.isConnected}, but additionally enforces that enabled vertices (as determined by indicator variables)
	 * form a single closed loop. Indicator values must be 0 or 1.
	 *
	 * @remarks
	 * When used on the line graph, this is the "one connected loop" constraint used in slitherlink, masyu, etc.
	 */
	isConnectedLoop: (
		indicatorVariables: ForceGetMap<TConcrete['edge'], Arith<Name>>,
		minimalEnabledVariables?: Iterable<TConcrete['edge']>
	) => Bool<Name>;

	/**
	 * @returns The degree of the vertex as per edge indicator variables for edges incident to the vertex.
	 */
	degree: (
		v: TConcrete['vertex'],
		edgeIndicators: ForceGetMap<TConcrete['edge'], Arith<Name>>
	) => Arith<Name>;

	inDegree: (
		v: TConcrete['vertex'],
		edgeIndicators: ForceGetMap<TConcrete['directedEdge'], Arith<Name>>
	) => Arith<Name>;

	outDegree: (
		v: TConcrete['vertex'],
		edgeIndicators: ForceGetMap<TConcrete['directedEdge'], Arith<Name>>
	) => Arith<Name>;

	/**
	 * @returns Maps of variables representing an inferred division of the graph into some number of rooted subtrees, each one consisting
	 * of adjacent vertices.
	 *
	 * This set of variables is useful for puzzles that involve "connected regions of some known size", e.g. nurikabe and fillomino.
	 *
	 * BEWARE: Callers of this function should place constraints on `rootAssignments` enforcing:
	 * ```
	 * Implies(
	 *     vertex A and B have the same root assignment,
	 *     vertex A and B are in the same tree
	 * )
	 *
	 * ```
	 * Expressing this statement requires domain knowledge about the puzzle, so it is not done by the shared helper.
	 * The converse is handled automatically.
	 *
	 * @remarks
	 * TODO: These constraints can be tricky to formulate in a way that makes Z3 efficient. Add guidance on the types of constraints that callers should add
	 * to enable efficient deduction similar to the one above, or figure out better ways to encapsulate things.
	 */
	treeStructureVariables: () => {
		/**
		 * The number of vertices in the subtree rooted at each vertex.
		 */
		subtreeSizes: ForceGetMap<TConcrete['vertex'], Arith<Name>>;
		/**
		 * Whether or not each directed edge is enabled in the tree structure
		 */
		edgeIndicators: ForceGetMap<TConcrete['directedEdge'], Arith<Name>>;
		/**
		 * Maps each vertex to the id of the vertex of its structural tree root.
		 */
		rootAssignments: ForceGetMap<TConcrete['vertex'], Arith<Name>>;
	};
}

export interface PuzzleModel<TSolution> {
	/**
	 * Assignments that distinguish puzzle solutions. Exclude auxiliary variables
	 * such as connectivity ranks, even when they have multiple valid assignments.
	 *
	 * Two solutions should be considered unique iff they differ in at least one of the key assignments.
	 */
	keyAssignments: readonly Expr<string>[];
	renderScene?(solution: TSolution): PuzzleScene;
	resolve(model: Model<string>): { solution: TSolution; output: string };
}

/** A puzzle model whose output bindings are laid out on a graph. */
export interface BuiltPuzzle<
	TGraph extends ConcreteGraphTypes<TGraph>,
	TSolution = GraphDisplay<TGraph>
> extends Pick<PuzzleModel<TSolution>, 'keyAssignments' | 'renderScene'> {
	output: GraphOutput<TGraph>;
	decodeSolution(
		model: Model<string>,
		display: GraphDisplay<TGraph>
	): TSolution;
}

/** Resolve graph bindings once and share the display between decoding and text layout. */
export function graphModel<G extends ConcreteGraphTypes<G>, S>(
	model: BuiltPuzzle<G, S>,
	render: (display: GraphDisplay<G>) => string
): PuzzleModel<S> {
	return {
		keyAssignments: model.keyAssignments,
		renderScene: model.renderScene?.bind(model),
		resolve(assignment) {
			const display = model.output.resolve(assignment);
			return {
				solution: model.decodeSolution(assignment, display),
				output: render(display),
			};
		},
	};
}

/** Default model for puzzles whose resolved display is their desired output. */
export function createGraphModel<TGraph extends ConcreteGraphTypes<TGraph>>(
	output: GraphOutput<TGraph>,
	keyAssignments: readonly Expr<string>[]
): BuiltPuzzle<TGraph> {
	return {
		output,
		keyAssignments,
		decodeSolution: (_model, display) => display,
	};
}

/** Distinguish failures producing a solution's output from solver failures. */
export class SolverRenderError extends Error {
	constructor(cause: unknown) {
		super(cause instanceof Error ? cause.message : String(cause), {
			cause,
		});
	}
}

export type SolveResult<TSolution> =
	| {
			status: 'sat';
			solution: TSolution;
			output: string;
			scene?: PuzzleScene;
	  }
	| { status: 'unsat' | 'unknown' };
