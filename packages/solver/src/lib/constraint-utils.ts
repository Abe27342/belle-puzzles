/**
 * Utility functions for defining commonly occurring constraints in puzzles.
 */

import type { Arith, Bool, Context, Solver } from 'z3-solver';
import type { CellPathModel } from './edge-value-model.js';
import {
	createForceGetMap,
	ensureNonEmpty,
	ForceGetMap,
	oob,
} from './utils.js';
import {
	CartesianGridGraph,
	HasNeighbors,
	PlanarGraph,
	ConcreteGraphTypes,
	GridVertex,
	GridEdge,
	GridFace,
	CartesianGraphTypes,
	Direction,
	Vector,
} from './graph/index.js';
import type {
	ContextExtended,
	GraphConstraintExtensions,
	GridConstraintExtensions,
} from './puzzle.js';

export function createConstraintExtensions<Name extends string>(
	context: Context<Name>,
	solver: Solver<Name>
): ContextExtended<Name> {
	const { And, Sum, Or, AtLeast, AtMost } = context;
	const bound = (a: Arith<Name>, b: number, c: number) =>
		And(a.ge(b), a.le(c));

	const All: (arr: Bool<Name>[]) => Bool<Name> = (arr) => And(...arr);

	const off = context.Bool.val(false);
	const on = context.Bool.val(true);
	const Some: (arr: Bool<Name>[]) => Bool<Name> = (arr) =>
		AtLeast([off, ...arr], 1);

	const In: (a: Arith<Name>, arr: Iterable<number>) => Bool<Name> = (
		a,
		arr
	) => Or(...Array.from(arr, (x) => a.eq(x)));

	const Exactly: (args: Bool<Name>[], k: number) => Bool<Name> = (args, k) =>
		args.length === 0
			? context.Bool.val(k === 0)
			: AtLeast(ensureNonEmpty(args), k).and(
					AtMost(ensureNonEmpty(args), k)
			  );

	const None: (arr: Bool<Name>[]) => Bool<Name> = (arr) =>
		And(...arr.map((x) => x.not()));

	const zero = context.Int.const('zero');
	solver.add(zero.eq(0));

	const ints = <TKey>(
		keys: Iterable<TKey>,
		optionsArg?: Partial<{ min: number; max: number; name: string }>
	): ForceGetMap<TKey, Arith<Name>> => {
		const options = optionsArg ?? {};
		const map = createForceGetMap<TKey, Arith<Name>>();
		for (const key of keys) {
			const variable = context.Int.const(
				`${options.name ?? ''}_${key}_${crypto.randomUUID()}`
			);

			if (options.min !== undefined) {
				solver.add(variable.ge(options.min));
			}
			if (options.max !== undefined) {
				solver.add(variable.le(options.max));
			}

			map.set(key, variable);
		}

		return map;
	};

	const indicators = <TKey>(
		keys: Iterable<TKey>,
		optionsArg?: Partial<{ name: string }>
	): ForceGetMap<TKey, Arith<Name>> => {
		return ints(keys, { min: 0, max: 1, name: optionsArg?.name });
	};

	const extendedContext: Omit<ContextExtended<Name>, 'graphConstraints'> = {
		...context,
		solver,
		All,
		Some,
		None,
		Bound: bound,
		Exactly,
		SumArray: (arr: Arith<Name>[]) =>
			Sum(...ensureNonEmpty(arr.length > 0 ? arr : [zero])),
		In,
		zero,
		off,
		on,
		ints,
		indicators,
		gridConstraints: (grid) => createGridConstraintUtils(context, grid),
		bools<TKey>(keys: Iterable<TKey>, { name = '' } = {}) {
			const map = createForceGetMap<TKey, Bool<Name>>();
			for (const key of keys) {
				map.set(
					key,
					context.Bool.const(`${name}_${key}_${crypto.randomUUID()}`)
				);
			}
			return map;
		},
	};

	return {
		...extendedContext,
		graphConstraints: (graph) =>
			createGraphConstraintUtils(extendedContext, graph),
	};
}

interface GridCell<T> {
	readonly right: T;
	readonly down: T;
	isInBounds(): boolean;
}

/** Yield each complete 2x2 block in row-major order, starting at its top left. */
export function* twoByTwoBlocks<T extends GridCell<T>>(
	cells: Iterable<T>
): Iterable<[T, T, T, T]> {
	for (const cell of cells) {
		const { right, down } = cell;
		if (
			right.isInBounds() &&
			down.isInBounds() &&
			down.right.isInBounds()
		) {
			yield [cell, right, down, down.right];
		}
	}
}

/** Assign exactly the playable cells of a full rectangle to one region. */
export function* rectangleConstraints(
	context: ContextExtended<string>,
	grid: CartesianGridGraph,
	assignments: ForceGetMap<GridFace, Arith<string>>,
	id: number,
	left: Arith<string>,
	top: Arith<string>,
	width: Arith<string>,
	height: Arith<string>
) {
	const { Sum, And, Not, Iff } = context;
	const right = Sum(left, width);
	const bottom = Sum(top, height);
	const { minX, maxX, minY, maxY } = grid.bounds;
	yield right.le(maxX + 1);
	yield bottom.le(maxY + 1);
	for (let y = minY; y <= maxY; y++) {
		for (let x = minX; x <= maxX; x++) {
			const face = grid.getFace([x, y]);
			const inside = And(
				top.le(y),
				bottom.gt(y),
				left.le(x),
				right.gt(x)
			);
			yield face.isInBounds()
				? Iff(assignments.forceGet(face).eq(id), inside)
				: Not(inside);
		}
	}
}

function createGridConstraintUtils<Name extends string>(
	context: Context<Name>,
	grid: CartesianGridGraph
): GridConstraintExtensions<Name> {
	const blocks: {
		[K in 'face' | 'vertex']: () => Iterable<CartesianGraphTypes[K][]>;
	} = {
		face: () => twoByTwoBlocks(grid.faces()),
		vertex: () => twoByTwoBlocks(grid.vertices()),
	};
	return {
		*eightNeighbors(cell) {
			for (const direction of [
				...Direction.cardinals,
				...Direction.interCardinals,
			]) {
				const neighbor = cell.translate(direction);
				if (neighbor.isInBounds()) {
					yield { neighbor };
				}
			}
		},
		noTwoByTwoSatisfies(type, predicate) {
			return context.And(
				...Array.from(blocks[type](), (block) =>
					context.Not(context.And(...block.map(predicate)))
				)
			);
		},
	};
}

/**
 * @returns an iterable of all neighbors that are at most `steps` away from the given vertex.
 *
 * @remarks
 * I implemented this for Ripple Effect, at the time misunderstanding the constraint as requiring all neighbors within a certain distance to be considered.
 * It might be useful for some other puzzle types, so leaving it around for now.
 */
export function* nearestNeighbors<T extends HasNeighbors<T>>(
	vertex: T,
	steps: number,
	visited: Set<T> = new Set()
): Iterable<T> {
	if (visited.has(vertex)) {
		return;
	}

	visited.add(vertex);
	yield vertex;

	if (steps > 0) {
		for (const neighbor of vertex.neighbors()) {
			// This implementation works for both vertices and faces
			yield* nearestNeighbors(neighbor, steps - 1, visited);
		}
	}
}

/**
 * Count the origin and the faces visible along straight rays. The caller
 * determines whether each crossed edge is traversable or blocks the ray.
 */
export function* sightLineSumConstraints(
	context: ContextExtended<string>,
	v: GridFace,
	count: number,
	canCross: (edge: GridEdge) => Bool<string>
) {
	function* ray(first: GridEdge) {
		const direction = first.bearingFrom(v).scale(2);
		for (let edge = first; ; edge = edge.translate(direction)) {
			yield canCross(edge);
		}
	}
	yield visibleCountConstraint(
		context,
		count,
		Array.from(v.incidentEdges(), ray)
	);
}

/** Count the origin and consecutive visible faces along each ray. The origin must itself be visible. */
export function* faceSightLineSumConstraints(
	context: ContextExtended<string>,
	origin: GridFace,
	count: number,
	isVisible: (face: GridFace) => Bool<string>
) {
	function* ray(direction: Vector) {
		for (const face of sightLine(origin.translate(direction), direction)) {
			yield isVisible(face);
		}
	}
	yield isVisible(origin);
	yield visibleCountConstraint(context, count, Direction.cardinals.map(ray));
}

/** Each ray supplies the condition for taking its next step, excluding the origin. */
function visibleCountConstraint(
	context: ContextExtended<string>,
	count: number,
	rays: Iterable<Iterable<Bool<string>>>
) {
	const terms: Arith<string>[] = [context.Int.val(1)];
	for (const ray of rays) {
		let visible = context.on;
		let steps = 0;
		for (const step of ray) {
			visible = visible.and(step);
			terms.push(context.If(visible, 1, 0));
			// With the origin already counted, seeing this far would exceed the clue.
			if (++steps >= count) {
				break;
			}
		}
	}
	return context.SumArray(terms).eq(count);
}

/**
 * Utility functions for defining constraints on a Cartesian grid in terms of nonnegative edge values.
 */
export interface CellPathConstraintUtils {
	/** Constraints and utility functions on edge values used to construct the utils */
	edges: {
		/**
		 * @returns The edge value variable, or an always-zero variable if the edge is out-of-bounds.
		 */
		getEdgeVar: (e: GridEdge) => Arith<string>;
		/**
		 * Edges pass vertically through this cell
		 */
		goesVerticallyThrough: (v: GridFace) => Bool<string>;
		/**
		 * Edges pass horizontally through this cell
		 */
		goesHorizontallyThrough: (v: GridFace) => Bool<string>;
		/**
		 * At least one edge passes horizontally through this cell
		 */
		hasHorizontalEdge: (v: GridFace) => Bool<string>;
		/**
		 * At least one edge passes vertically through this cell
		 */
		hasVerticalEdge: (v: GridFace) => Bool<string>;
	};
	/**
	 * Masyu constraints on edge variables used to construct the utils.
	 */
	masyu: MasyuConstraints;
	/**
	 * Shingoki constraints on edge variables used to construct the utils.
	 */
	shingoki: ShingokiConstraints;
}

/**
 * Pearl constraints for Masyu puzzles on a Cartesian grid.
 */
export interface MasyuConstraints {
	/**
	 * The loop turns 90 degrees at this cell, and continues straight on either side.
	 */
	blackPearl: (v: GridFace) => Bool<string>;
	/**
	 * The loop goes straight through this cell, but turns on at least one adjacent cell.
	 */
	whitePearl: (v: GridFace) => Bool<string>;
}

export interface ShingokiConstraints {
	/**
	 * The loop turns 90 degrees at this cell.
	 */
	blackPearl: (v: GridFace) => Bool<string>;
	/**
	 * The loop passes straight through this cell.
	 */
	whitePearl: (v: GridFace) => Bool<string>;
}

export function createCellPathConstraintUtils(
	context: ContextExtended<string>,
	model: CellPathModel<number>
): CellPathConstraintUtils {
	const { And, Or, zero } = context;
	const getEdgeVar = (edge: GridEdge) => {
		const crossing = model.dual.getEdge(edge);
		return crossing ? model.variables.forceGet(crossing) : zero;
	};

	// Some predicates that are helpful for defining constraints related to pearl colors.
	const goesVerticallyThrough = (v: GridFace) =>
		And(
			getEdgeVar(v.namedEdges.top).gt(0),
			getEdgeVar(v.namedEdges.bottom).gt(0)
		);

	const goesHorizontallyThrough = (v: GridFace) =>
		And(
			getEdgeVar(v.namedEdges.left).gt(0),
			getEdgeVar(v.namedEdges.right).gt(0)
		);

	// Whether one of the horizontal edges adjacent to the cell is used.
	const hasHorizontalEdge = (v: GridFace) =>
		Or(
			getEdgeVar(v.namedEdges.left).gt(0),
			getEdgeVar(v.namedEdges.right).gt(0)
		);

	// Whether one of the vertical edges adjacent to the cell is used.
	const hasVerticalEdge = (v: GridFace) =>
		Or(
			getEdgeVar(v.namedEdges.top).gt(0),
			getEdgeVar(v.namedEdges.bottom).gt(0)
		);

	const masyu = {
		blackPearl: (v: GridFace) => {
			const leftUsed = goesHorizontallyThrough(v.left);
			const rightUsed = goesHorizontallyThrough(v.right);
			const downUsed = goesVerticallyThrough(v.down);
			const upUsed = goesVerticallyThrough(v.up);
			return Or(
				And(downUsed, Or(leftUsed, rightUsed)),
				And(upUsed, Or(leftUsed, rightUsed))
			);
		},
		whitePearl: (v: GridFace) => {
			return Or(
				And(
					goesVerticallyThrough(v),
					Or(hasHorizontalEdge(v.up), hasHorizontalEdge(v.down))
				),
				And(
					goesHorizontallyThrough(v),
					Or(hasVerticalEdge(v.left), hasVerticalEdge(v.right))
				)
			);
		},
	};

	const shingoki = {
		blackPearl: (v: GridFace) =>
			And(hasHorizontalEdge(v), hasVerticalEdge(v)),
		whitePearl: (v: GridFace) =>
			Or(goesHorizontallyThrough(v), goesVerticallyThrough(v)),
	};

	return {
		edges: {
			getEdgeVar,
			goesVerticallyThrough,
			goesHorizontallyThrough,
			hasHorizontalEdge,
			hasVerticalEdge,
		},
		masyu,
		shingoki,
	};
}

function createGraphConstraintUtils<
	TConcrete extends ConcreteGraphTypes<TConcrete>,
	Name extends string
>(
	context: Omit<ContextExtended<Name>, 'graphConstraints'>,
	grid: PlanarGraph<TConcrete>
): GraphConstraintExtensions<TConcrete, Name> {
	const { SumArray } = context;
	const degree = (
		v: TConcrete['vertex'],
		map: ForceGetMap<TConcrete['edge'], Arith<Name>>
	) => SumArray(Array.from(v.incidentEdges(), (e) => map.forceGet(e)));

	const inDegree = (
		v: TConcrete['vertex'],
		map: ForceGetMap<TConcrete['directedEdge'], Arith<Name>>
	) => SumArray(Array.from(v.incomingEdges(), (e) => map.forceGet(e)));

	const outDegree = (
		v: TConcrete['vertex'],
		map: ForceGetMap<TConcrete['directedEdge'], Arith<Name>>
	) => SumArray(Array.from(v.outgoingEdges(), (e) => map.forceGet(e)));

	function isConnected<T extends HasNeighbors<T>, TVar = Arith<Name>>(
		valueVariables: ForceGetMap<T, TVar>,
		good: (v: TVar) => Bool<Name>,
		minimalEnabledVariables?: Iterable<T>,
		neighbors: (v: T) => Iterable<{ neighbor: T; when?: Bool<Name> }> = (
			v
		) => Array.from(v.neighbors(), (neighbor) => ({ neighbor }))
	): Bool<Name> {
		const { Or, And, AtMost, Iff, Not } = context;
		const constraints: Bool<Name>[] = [];
		const vertices = Array.from(valueVariables.keys());
		const connectivityVariables = context.ints(vertices, {
			min: -1,
			max: vertices.length,
			name: 'connectivity',
		});

		for (const v of vertices) {
			const valueVariable = valueVariables.forceGet(v);
			const conVar = connectivityVariables.forceGet(v);
			constraints.push(
				Iff(Not(good(valueVariable)), conVar.eq(-1)),
				Iff(good(valueVariable), conVar.ge(0))
			);
		}

		const varFor = (v: T) => connectivityVariables.forceGet(v);
		const candidates =
			minimalEnabledVariables === undefined
				? undefined
				: new Set(minimalEnabledVariables);
		const roots = Array.from(candidates ?? vertices, (v) =>
			varFor(v).eq(0)
		);
		constraints.push(roots.length === 1 ? roots[0] : Or(...roots));
		if (roots.length > 1) {
			constraints.push(AtMost(ensureNonEmpty(roots), 1));
		}
		if (candidates) {
			for (const v of vertices) {
				if (!candidates.has(v)) {
					constraints.push(varFor(v).neq(0));
				}
			}
		}

		for (const v of vertices) {
			const connectivityVar = connectivityVariables.get(v) ?? oob(v);
			constraints.push(
				Or(
					connectivityVar.eq(-1),
					connectivityVar.eq(0),
					...Array.from(neighbors(v), ({ neighbor, when }) => {
						const rank = varFor(neighbor);
						const lower = And(
							rank.lt(connectivityVar),
							rank.neq(-1)
						);
						return when === undefined ? lower : And(when, lower);
					})
				)
			);
		}
		return And(...constraints);
	}

	function isConnectedLoop(
		indicatorVariables: ForceGetMap<TConcrete['edge'], Arith<Name>>,
		minimalEnabledVariables?: Iterable<TConcrete['edge']>
	): Bool<Name> {
		return context.And(
			isConnected(
				indicatorVariables,
				(v) => v.gt(0),
				minimalEnabledVariables
			),
			...Array.from(grid.vertices(), (v) => {
				const d = degree(v, indicatorVariables);
				return context.Or(d.eq(0), d.eq(2));
			})
		);
	}

	const treeStructureVariables = () => {
		const vertexToId = createForceGetMap<TConcrete['vertex'], number>(
			Array.from(grid.vertices(), (v, i) => [v, i])
		);
		const max = vertexToId.size;

		const { solver, Not, And, If, Implies } = context;
		const edgeIndicators = context.indicators(grid.directedEdges(), {
			name: 'edgeIndicators',
		});
		// Number of vertices in the subtree rooted at each vertex.
		const subtreeSizes = context.ints(grid.vertices(), {
			min: 1,
			max,
			name: 'rootedSubtreeSize',
		});
		// Maps each vertex to its assigned root.
		const rootAssignments = context.ints(grid.vertices(), {
			min: 0,
			max,
			name: 'rootOf',
		});

		// Enforce the indicator variables form a tree.
		for (const edge of grid.directedEdges()) {
			// At most one of an edge and its inversion can be enabled.
			solver.add(
				Not(
					And(
						...[edge, edge.invert()].map((e) =>
							edgeIndicators.forceGet(e).eq(1)
						)
					)
				)
			);

			solver.add(inDegree(edge.to, edgeIndicators).le(1));
		}

		for (const vertex of grid.vertices()) {
			// Enforce subtree counts correctly represent the number of vertices in the subtree rooted at this vertex.
			solver.add(
				subtreeSizes.forceGet(vertex).eq(
					SumArray(
						Array.from(vertex.outgoingEdges(), (e) => {
							return If(
								edgeIndicators.forceGet(e).eq(1),
								subtreeSizes.forceGet(e.to),
								0
							);
						})
					).add(1)
				)
			);
		}

		for (const vertex of grid.vertices()) {
			const vertexIndex = vertexToId.forceGet(vertex);
			solver.add(
				// Each root vertex is identified by its flattened index.
				Implies(
					inDegree(vertex, edgeIndicators).eq(0),
					rootAssignments.forceGet(vertex).eq(vertexIndex)
				),
				// Use the lowest possible index for each root. This is not a necessary constraint for correctness, but it
				// vastly reduces the search space and is necessary in practice.
				rootAssignments.forceGet(vertex).le(vertexIndex)
			);
		}

		for (const edge of grid.directedEdges()) {
			const fromAssignment = rootAssignments.forceGet(edge.from);
			const toAssignment = rootAssignments.forceGet(edge.to);
			solver.add(
				// All vertices that are part of the same tree must be assigned the same unique root.
				Implies(
					edgeIndicators.forceGet(edge).eq(1),
					fromAssignment.eq(toAssignment)
				)
			);
		}

		return { edgeIndicators, subtreeSizes, rootAssignments };
	};

	return {
		degree,
		inDegree,
		outDegree,
		isConnected,
		isConnectedLoop,
		treeStructureVariables,
	};
}

export function* sightLine<T extends GridFace | GridVertex>(
	face: T,
	direction: Vector
): Iterable<T> {
	for (
		let currentFace = face;
		currentFace.isInBounds();
		currentFace = currentFace.translate(direction) as T
	) {
		yield currentFace;
	}
}
