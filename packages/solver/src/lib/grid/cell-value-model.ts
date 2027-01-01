import type { Arith, Context, Model, Solver } from 'z3-solver';
import { cartesianModel, outputFactories } from '../cartesian-grid-puzzle.js';
import type {
	CartesianGraphTypes,
	CartesianGridGraph,
	GridFace,
} from '../graph/index.js';
import {
	createGraphOutput,
	variable,
	type GraphOutput,
} from '../graph-output.js';
import type { PuzzleModel } from '../puzzle.js';
import { formatDigit } from '../puzzle-numbers.js';
import type { SceneFace } from '../scene/cell-scene.js';
import { tileGlyph } from '../scene/scene.js';
import {
	createValueSceneRenderer,
	type ValueSceneOptions,
} from '../scene/value-scene.js';
import {
	createValueBindings,
	type GridValueModelProps,
	type ValueBindingOptions,
	type ValueModel,
	type ValueModelOptions,
	type ValueVariables,
} from '../value-model.js';
import type { GridCell } from './ast.js';
import type { ParsedBoard } from './board.js';
import { formatGrid } from './formatter.js';

type Board = CartesianGridGraph | ParsedBoard;
export type CellValueSolution<
	V extends number,
	G extends Board = CartesianGridGraph
> = Map<SceneFace<G>, V>;

export type CellValueModel<
	V extends number,
	G extends Board = CartesianGridGraph
> = [G] extends [CartesianGridGraph]
	? ValueModel<GridFace, V, CartesianGraphTypes>
	: PuzzleModel<CellValueSolution<V, G>> &
			Pick<ValueVariables<SceneFace<G>, V>, 'variables'>;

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

export interface CellValueOptions<G extends Board, V extends number> {
	/** The nonempty set of integers each cell's solution variable may take. */
	values: readonly V[];
	/**
	 * Select which cells receive variables and appear in the decoded solution.
	 * For example, Kakuro includes playable cells but excludes clue cells.
	 * @default All present faces.
	 */
	faces?: Iterable<SceneFace<G>>;
	/**
	 * Constrain each listed face to the supplied value. Conflicting values or
	 * values outside `values` make the puzzle unsatisfiable. Fixed values appear
	 * as numeric givens unless `scene.givens` supplies tiles for that face.
	 */
	fixedValues?: Iterable<readonly [SceneFace<G>, number]>;
	/**
	 * Map solution values to text without changing the diagram. Supply one
	 * glyph table for all cells or a function that returns a table per face.
	 * @default The glyph for `scene.tile(value)` if configured, otherwise the numeric value.
	 */
	glyphs?: ValueBindingOptions<SceneFace<G>, V>['glyphs'];
	/**
	 * Configure diagram tiles, given and clue overlays, and borders.
	 * Unlike `fixedValues`, diagram givens do not constrain the solution.
	 */
	scene?: ValueSceneOptions<G, V>;
	/**
	 * Show regions of equal values, as in Fillomino. Draw answer borders
	 * between unequal neighbors in the diagram and suppress dividers between
	 * equal neighbors in bordered square text.
	 * @default false
	 */
	separateRegions?: boolean;
}

type GraphOptions<V extends number> = CellValueOptions<
	CartesianGridGraph,
	V
> & {
	bind?: ValueModelOptions<GridFace, V, CartesianGraphTypes>['bind'];
};

type GraphArgs<V extends number> = [GridValueModelProps, GraphOptions<V>];
type GridArgs<V extends number> = [
	ParsedBoard,
	CellValueOptions<ParsedBoard, V>
];

function usesGraphOutput<V extends number>(
	args: GraphArgs<V> | GridArgs<V>
): args is GraphArgs<V> {
	return !('gridType' in args[0]);
}

/** Cartesian buildModel hooks retain mutable graph bindings for composing other outputs. */
export function createCellValueModel<const V extends number>(
	context: Context<string>,
	solver: Solver<string>,
	props: GridValueModelProps,
	options: GraphOptions<V>
): CellValueModel<V>;
/** Materialized boards provide their own layout and return a ready-to-solve text model. */
export function createCellValueModel<
	G extends ParsedBoard,
	const V extends number
>(
	context: Context<string>,
	solver: Solver<string>,
	board: G,
	options: CellValueOptions<G, V>
): CellValueModel<V, G>;
export function createCellValueModel<V extends number>(
	context: Context<string>,
	solver: Solver<string>,
	...args: GraphArgs<V> | GridArgs<V>
): CellValueModel<V> | CellValueModel<V, ParsedBoard> {
	if (usesGraphOutput(args)) {
		const [{ grid, output: source }, options] = args;
		const { bindings, ...model } = createCells(
			context,
			solver,
			grid,
			grid.faces(),
			options,
			(face) => `f_${face}`
		);
		const output = createGraphOutput<CartesianGraphTypes>(source);
		for (const [face, binding] of bindings) {
			if (options.bind) {
				options.bind(output, face, binding);
			} else {
				output.faces.set(face, binding);
			}
		}
		if (options.separateRegions) {
			bindRegionBorders(grid, output, model.variables);
		}
		return { ...model, output };
	}
	const [board, options] = args;
	const { bindings, variables, keyAssignments, decodeSolution, renderScene } =
		createCells(
			context,
			solver,
			board,
			board.cells.keys(),
			options,
			(_, index) => `cell_${index}`
		);
	if (board.gridType === 'square') {
		const output = outputFactories.linedGrid(board.graph);
		for (const face of board.graph.faces()) {
			const binding = bindings.get(face);
			if (binding) {
				output.faces.set(face, binding);
			}
		}
		if (options.separateRegions) {
			bindRegionBorders(board.graph, output, variables);
		}
		return {
			variables,
			...cartesianModel<CellValueSolution<V, ParsedBoard>>(board.graph, {
				keyAssignments,
				renderScene,
				output,
				decodeSolution,
			}),
		};
	}
	return {
		variables,
		keyAssignments,
		renderScene,
		resolve(assignment: Model<string>) {
			const replacements = new Map<GridCell, string>();
			for (const [face, [cell]] of board.cells) {
				const binding = bindings.get(face);
				if (binding) {
					replacements.set(cell, binding.resolve(assignment));
				}
			}
			return {
				output: formatGrid(board.document, replacements),
				solution: decodeSolution(assignment),
			};
		},
	};
}

function createCells<G extends Board, V extends number>(
	context: Context<string>,
	solver: Solver<string>,
	board: G,
	faces: Iterable<SceneFace<G>>,
	options: CellValueOptions<G, V>,
	name: (face: SceneFace<G>, index: number) => string
) {
	const { values, fixedValues, scene, glyphs, separateRegions } = options;
	const tile = scene?.tile;
	const model = createValueBindings(context, solver, {
		keys: options.faces ?? faces,
		values,
		name,
		glyphs,
		format: tile
			? (value) => tileGlyph(tile(value))
			: 'gridType' in board && board.gridType !== 'square'
			? formatDigit
			: String,
	});
	const givens = new Map(scene?.givens);
	for (const [face, value] of fixedValues ?? []) {
		solver.add(model.variables.forceGet(face).eq(value));
		if (!givens.has(face)) {
			givens.set(face, value);
		}
	}
	if (!scene && !fixedValues && !separateRegions) {
		return { ...model, renderScene: undefined };
	}
	const renderScene = createValueSceneRenderer<G, V>(board, {
		...scene,
		givens,
		border: separateRegions
			? (a, b, solution) =>
					scene?.border?.(a, b, solution) ??
					regionBorder(a, b, solution)
			: scene?.border,
	});
	return { ...model, renderScene };
}

function regionBorder<F>(a: F, b: F, solution?: ReadonlyMap<F, number>) {
	const first = solution?.get(a);
	const second = solution?.get(b);
	return first !== undefined && second !== undefined && first !== second
		? 'answer'
		: undefined;
}

function bindRegionBorders(
	grid: CartesianGridGraph,
	output: GraphOutput<CartesianGraphTypes>,
	variables: Pick<ReadonlyMap<GridFace, Arith<string>>, 'get'>
) {
	for (const edge of grid.edges()) {
		const [a, b] = edge.incidentFaces();
		const left = variables.get(a);
		const right = b && variables.get(b);
		if (left && right) {
			output.edges.set(
				edge,
				variable(
					left.neq(right),
					(value) => value.ctx.isTrue(value),
					(divider) =>
						divider ? (edge.isHorizontal ? '-' : '|') : ' '
				)
			);
		}
	}
}
