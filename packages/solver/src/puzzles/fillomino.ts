import { registerGridPuzzle } from '../catalog.js';
import type { GridCell, GridDocument } from '../lib/grid/ast.js';
import { ParseError } from '../lib/parsing/parse-error.js';
import { parseDecimalInteger } from '../lib/puzzle-numbers.js';
import {
	createCellGrid,
	createCellSceneRenderer,
	createCellValueModel,
	DualGraph,
	type Bool,
	type CellFace,
	type CellGraphTypes,
	type CellGrid,
	type CellValueModel,
	type ContextExtended,
	type DualGraphTypes,
	type PuzzleDefinition,
	type Solver,
} from '../lib/index.js';

export class FillominoPuzzle
	implements PuzzleDefinition<string, Map<CellFace, number>>
{
	static readonly example = `
. . . 3  .   . . . 5
. . 8 3 [10] . . 5 .
. 3 . .  .   4 4 . .
1 3 . 3  .   . 2 . .
. 2 . .  3   . . 2 .
. . 2 .  .   3 . 1 3
. . 4 4  .   . . 3 .
. 4 . .  4   3 3 . .
6 . . .  .   1 . . .
`.trim();

	static readonly registration = registerGridPuzzle({
		name: 'Fillomino',
		instructions: 'Enter numeric cell clues.',
		parser: FillominoPuzzle,
		preview: (puzzle) => puzzle.preview(),
		grids: {
			square: {
				example: FillominoPuzzle.example,
				instructions: 'Enter a rectangular grid of numeric cell clues.',
			},
			hexagonal: {
				example: ` | 2 .
< . 3 1
 > 3 .`,
			},
			triangular: {
				example: `* - * - *
~ ~ 3 ~ ~
~ . . . ~
2 . . . 3`,
			},
		},
	});

	static fromGrid(document: GridDocument): FillominoPuzzle {
		const board = createCellGrid(document);
		const givens = new Map<CellFace, number>();
		for (const [face, slots] of board.cells) {
			const value = parseClue(document.source, slots[0]);
			if (value !== undefined) {
				givens.set(face, value);
			}
		}
		return new FillominoPuzzle(board, givens);
	}

	readonly #renderScene;

	constructor(
		readonly board: CellGrid,
		readonly givens: ReadonlyMap<CellFace, number>
	) {
		this.#renderScene = fillominoRenderer(board, givens);
	}

	preview() {
		return this.#renderScene(undefined);
	}

	build(context: ContextExtended<string>, solver: Solver<string>) {
		const model = createCellValueModel(context, solver, this.board, {
			values: Array.from(
				{ length: this.board.cells.size },
				(_, i) => i + 1
			),
			fixedValues: this.givens,
			separateRegions: true,
		});
		const dual = new DualGraph<CellGraphTypes>(this.board.patch);
		addRegionConstraints(context, solver, dual, model);
		for (const [face, size] of this.givens) {
			if (size >= 1 && size <= 5) {
				solver.add(
					smallRegionConstraint(
						context,
						dual.getVertex(face),
						size,
						this.givens,
						model
					)
				);
			}
		}
		model.renderScene = this.#renderScene;
		return model;
	}
}

function parseClue(source: string, token: GridCell) {
	if (token.value === '.') {
		return undefined;
	}
	const value = parseDecimalInteger(token.value);
	if (value === undefined) {
		throw new ParseError(
			source,
			`Invalid number ${JSON.stringify(token.value)}.`,
			token.span.start,
			token.span.end
		);
	}
	return value;
}

function fillominoRenderer(
	grid: CellGrid,
	givens: ReadonlyMap<CellFace, number>
) {
	return createCellSceneRenderer(grid, {
		tiles(face, solution: ReadonlyMap<CellFace, number> | undefined) {
			const value = (solution ?? givens).get(face);
			return value === undefined
				? []
				: [
						{
							tile: { kind: 'number', value },
							layer: givens.has(face) ? 'given' : 'answer',
						},
				  ];
		},
		border(a, b, solution) {
			return solution && solution.get(a) !== solution.get(b)
				? 'answer'
				: undefined;
		},
	});
}

function addRegionConstraints(
	context: ContextExtended<string>,
	solver: Solver<string>,
	dual: DualGraph<CellGraphTypes>,
	model: CellValueModel<number>
) {
	const graph =
		context.graphConstraints<DualGraphTypes<CellGraphTypes>>(dual);
	const { edgeIndicators, subtreeSizes, rootAssignments } =
		graph.treeStructureVariables();
	const { Implies } = context;

	// Only the root counts the whole region. A proper subtree excludes at
	// least its parent, so bound it strictly even before the root is known.
	for (const vertex of dual.vertices()) {
		const size = subtreeSizes.forceGet(vertex);
		const value = model.variables.forceGet(vertex.primal);
		solver.add(
			context.If(
				graph.inDegree(vertex, edgeIndicators).eq(0),
				size.eq(value),
				size.lt(value)
			)
		);
	}

	for (const edge of dual.directedEdges()) {
		const sameValue = model.variables
			.forceGet(edge.from.primal)
			.eq(model.variables.forceGet(edge.to.primal));
		solver.add(
			Implies(edgeIndicators.forceGet(edge).eq(1), sameValue),
			// Adjacent equal values must belong to the same region.
			Implies(
				sameValue,
				rootAssignments
					.forceGet(edge.from)
					.eq(rootAssignments.forceGet(edge.to))
			)
		);
	}
}

type CellVertex = DualGraphTypes<CellGraphTypes>['vertex'];

// Performance optimization only: the tree constraints already imply these
// alternatives. Enumerate small regions so Z3 can rule out whole shapes at once.
function smallRegionConstraint(
	context: ContextExtended<string>,
	start: CellVertex,
	size: number,
	givens: ReadonlyMap<CellFace, number>,
	model: CellValueModel<number>
) {
	const shapes: Bool<string>[] = [];
	function expand(
		region: Set<CellVertex>,
		excluded: ReadonlySet<CellVertex>
	) {
		const border = new Set<CellVertex>();
		for (const cell of region) {
			for (const neighbor of cell.neighbors()) {
				if (!region.has(neighbor)) {
					border.add(neighbor);
				}
			}
		}

		// Touching clues of the same size must belong to this region.
		const required = [...border].filter(
			(cell) => givens.get(cell.primal) === size
		);
		if (required.length) {
			if (region.size + required.length <= size) {
				expand(new Set([...region, ...required]), excluded);
			}
			return;
		}
		if (region.size === size) {
			const terms: Bool<string>[] = [];
			for (const cell of region) {
				if (!givens.has(cell.primal)) {
					terms.push(model.variables.forceGet(cell.primal).eq(size));
				}
			}
			for (const cell of border) {
				if (!givens.has(cell.primal)) {
					terms.push(model.variables.forceGet(cell.primal).neq(size));
				}
			}
			shapes.push(terms.length ? context.All(terms) : context.on);
			return;
		}

		// Exclude earlier siblings so each connected shape has one growth order.
		const skipped = new Set(excluded);
		for (const cell of border) {
			if (!givens.has(cell.primal) && !skipped.has(cell)) {
				expand(new Set([...region, cell]), skipped);
				skipped.add(cell);
			}
		}
	}
	expand(new Set([start]), new Set());
	return shapes.length ? context.Or(...shapes) : context.off;
}
