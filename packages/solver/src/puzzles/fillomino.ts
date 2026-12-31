import { registerGridPuzzle } from '../catalog.js';
import {
	gridCells,
	type GridCell,
	type GridDocument,
} from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { ParseError } from '../lib/parsing/parse-error.js';
import { parseDecimalInteger } from '../lib/puzzle-numbers.js';
import {
	CartesianGridPuzzle,
	createCellSceneRenderer,
	createValueVariables,
	createGraphOutput,
	createLatticeValuePuzzle,
	DualGraph,
	Point,
	setFixedFaceValue,
	variable,
	type CartesianGraphTypes,
	type CartesianGridGraph,
	type CellFace,
	type ConcreteGraphTypes,
	type ContextExtended,
	type DualGraphTypes,
	type FaceGridSizeProps,
	type GridFace,
	type LatticeGrid,
	type PlanarGraph,
	type Solver,
} from '../lib/index.js';

export interface FillominoPuzzleProps extends FaceGridSizeProps {
	givens: { coord: Point; value: number }[];
}

export class FillominoPuzzle extends CartesianGridPuzzle<
	Map<GridFace, number>
> {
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

	static {
		registerGridPuzzle({
			name: 'Fillomino',
			instructions: 'Enter numeric cell clues.',
			parser: FillominoPuzzle,
			preview: (puzzle) => puzzle.preview(),
			grids: {
				square: {
					example: FillominoPuzzle.example,
					instructions:
						'Enter a rectangular grid of numeric cell clues.',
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
	}

	static fromText(text: string) {
		return FillominoPuzzle.fromGrid(parseGrid(text, 'square', 1));
	}

	static fromGrid(document: GridDocument<'square'>): FillominoPuzzle;
	static fromGrid(
		document: GridDocument
	): FillominoPuzzle | ReturnType<typeof createLatticeValuePuzzle>;
	static fromGrid(document: GridDocument) {
		if (document.gridType !== 'square') {
			return createLatticeValuePuzzle(document, {
				parseClue,
				renderer: fillominoRenderer,
				build: buildFillomino,
			});
		}
		const { rows } = document.layers[0];
		const givens: FillominoPuzzleProps['givens'] = [];
		for (const { address, slots } of gridCells(document)) {
			const value = parseClue(document.source, slots[0]);
			if (value !== undefined) {
				givens.push({ coord: new Point(address.x, address.y), value });
			}
		}
		return new FillominoPuzzle({
			faceWidth: rows[0].slots.length,
			faceHeight: rows.length,
			givens,
		});
	}

	readonly #givens = new Map<GridFace, number>();
	readonly #renderScene;

	constructor(props: FillominoPuzzleProps) {
		super(props);
		for (const { coord, value } of props.givens) {
			const face = this.grid.getFace(coord);
			if (!face.isInBounds()) {
				throw new Error(`Given at ${coord} is out of bounds`);
			}
			setFixedFaceValue(this.#givens, face, value);
		}
		this.#renderScene = fillominoRenderer(this.grid, this.#givens);
	}

	preview() {
		return this.#renderScene(undefined);
	}

	override build(context: ContextExtended<string>, solver: Solver<string>) {
		const model = buildFillomino<CartesianGraphTypes>(
			context,
			solver,
			this.grid,
			this.#givens
		);
		const output = createGraphOutput(this.output);
		for (const [face, expression] of model.variables) {
			output.faces.set(face, variable(expression, model.decode));
		}
		for (const edge of this.grid.edges()) {
			const [a, b] = edge.incidentFaces();
			if (b) {
				const boundary = model.variables
					.forceGet(a)
					.neq(model.variables.forceGet(b));
				output.edges.set(
					edge,
					variable(
						boundary,
						(value) => context.isTrue(value),
						(divider) =>
							divider ? (edge.isHorizontal ? '-' : '|') : ' '
					)
				);
			}
		}
		return { ...model, output, renderScene: this.#renderScene };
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
	grid: CartesianGridGraph | LatticeGrid,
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

function buildFillomino<G extends ConcreteGraphTypes<G>>(
	context: ContextExtended<string>,
	solver: Solver<string>,
	grid: PlanarGraph<G>,
	givens: ReadonlyMap<G['face'], number>
) {
	const dual = new DualGraph<G>(grid);
	const model = createValueVariables(context, solver, {
		keys: grid.faces(),
		values: Array.from(dual.vertices(), (_, i) => i + 1),
		name: (_, index) => `cell_${index}`,
	});
	for (const [face, value] of givens) {
		solver.add(model.variables.forceGet(face).eq(value));
	}
	const graph = context.graphConstraints<DualGraphTypes<G>>(dual);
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
	return model;
}
