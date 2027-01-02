import type { Arith, Context, Solver } from 'z3-solver';
import { outputFactories } from '../cartesian-grid-puzzle.js';
import type { GridEdge, CartesianGridGraph, GridFace } from '../graph/index.js';
import {
	variable,
	type GraphOutput,
	type RenderBinding,
} from '../graph-output.js';
import { formatDigit } from '../puzzle-numbers.js';
import { tileGlyph } from '../scene/scene.js';
import {
	createValueSceneRenderer,
	type CellGivens,
	type ValueSceneOptions,
} from '../scene/value-scene.js';
import {
	createValueModel,
	type ValueBindingOptions,
	type ValueModel,
	type ValueModelOptions,
} from '../value-model.js';
import type { GridType } from './ast.js';
import type { Board, BoardFace, BoardGraphTypes } from './board.js';

export type CellValueSolution<
	V extends number,
	G extends GridType = 'square'
> = Map<BoardFace<G>, V>;

export type CellValueModel<
	V extends number,
	G extends GridType = 'square'
> = ValueModel<BoardFace<G>, V, BoardGraphTypes<G>>;

export interface CellValueOptions<G extends GridType, V extends number> {
	/** The nonempty set of integers each cell's solution variable may take. */
	values: readonly V[];
	/**
	 * Select which cells receive variables and appear in the decoded solution.
	 * For example, Kakuro includes playable cells but excludes clue cells.
	 * @default All present faces.
	 */
	faces?: Iterable<BoardFace<G>>;
	/**
	 * Constrain each listed face to the supplied value. Conflicting values or
	 * values outside `values` make the puzzle unsatisfiable. Fixed values appear
	 * as numeric givens unless `scene.givens` supplies tiles for that face.
	 */
	fixedValues?: Iterable<readonly [BoardFace<G>, number]>;
	/**
	 * Map solution values to text without changing the diagram. Supply one
	 * glyph table for all cells or a function that returns a table per face.
	 * @default The glyph for `scene.tile(value)` if configured, otherwise the numeric value.
	 */
	glyphs?: ValueBindingOptions<BoardFace<G>, V>['glyphs'];
	/** Place a binding elsewhere or leave an existing clue intact instead of replacing the face. */
	bind?: ValueModelOptions<BoardFace<G>, V, BoardGraphTypes<G>>['bind'];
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

export interface CellModelSource<B extends Board> {
	board: B;
	output?: GraphOutput<BoardGraphTypes<B['gridType']>>;
	cellGivens?: CellGivens<B['gridType']>;
}

/**
 * Create one integer per `faces` entry (default: every present face), constrained
 * only to membership in `values` and equality to each supplied `fixedValues`
 * entry. Conflicting or out-of-domain fixes are unsatisfiable. Unmodeled faces
 * have no variable. Diagram givens, glyphs and borders impose no constraints;
 * there are no automatic relationships between cells or uniqueness rules.
 */
export function createCellValueModel<B extends Board, const V extends number>(
	context: Context<string>,
	solver: Solver<string>,
	{ board, output, cellGivens }: CellModelSource<B>,
	options: CellValueOptions<B['gridType'], V>
): CellValueModel<V, B['gridType']> {
	type G = B['gridType'];
	const { values, fixedValues, glyphs, separateRegions } = options;
	const scene = cellGivens
		? { ...cellGivens, ...options.scene }
		: options.scene;
	const tile = scene?.tile;
	const model = createValueModel<BoardFace<G>, V, BoardGraphTypes<G>>(
		context,
		solver,
		{
			keys: options.faces ?? board.graph.faces(),
			values,
			name: (face, index) =>
				board.gridType === 'square' ? `f_${face}` : `cell_${index}`,
			output:
				output ??
				(board.gridType === 'square'
					? outputFactories.linedGrid(board.graph)
					: undefined),
			bind:
				options.bind ??
				((out, face, binding) => out.faces.set(face, binding)),
			glyphs,
			format: tile
				? (value) => tileGlyph(tile(value))
				: board.gridType !== 'square'
				? formatDigit
				: String,
		}
	);
	if (separateRegions && board.gridType === 'square') {
		bindRegionBorders(board.graph, model.output.edges, model.variables);
	}
	const givens = new Map(scene?.givens);
	for (const [face, value] of fixedValues ?? []) {
		solver.add(model.variables.forceGet(face).eq(value));
		if (!givens.has(face)) {
			givens.set(face, value);
		}
	}
	if (!scene && !fixedValues && !separateRegions) {
		return model;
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

/**
 * Create one integer per modeled face (`faces`, default: all present faces).
 * Only the domain {0, 1} and explicit `fixedValues` equalities are enforced.
 * `isSelected(face)` tests for 1 without asserting it. Display givens do not
 * fix cells; no counts, adjacency, placement or connectivity rules are added.
 */
export function createBinaryCellModel<B extends Board>(
	context: Context<string>,
	solver: Solver<string>,
	source: CellModelSource<B>,
	options: Omit<CellValueOptions<B['gridType'], 0 | 1>, 'values'> = {}
) {
	const model = createCellValueModel(context, solver, source, {
		...options,
		values: [0, 1],
	});
	const isSelected = (face: BoardFace<B['gridType']>) =>
		model.variables.forceGet(face).eq(1);
	return { ...model, isSelected };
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
	edges: { set(edge: GridEdge, binding: RenderBinding): void },
	variables: Pick<ReadonlyMap<GridFace, Arith<string>>, 'get'>
) {
	for (const edge of grid.edges()) {
		const [a, b] = edge.incidentFaces();
		const left = variables.get(a);
		const right = b && variables.get(b);
		if (left && right) {
			edges.set(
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
