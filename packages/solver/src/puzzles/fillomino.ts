import { registerPuzzle, type GridVariant } from '../catalog.js';
import {
	gridCells,
	type CellGridType,
	type GridCell,
} from '../lib/grid/ast.js';
import type { TriangleRepresentative } from '../lib/lattice-address.js';
import { formatGrid } from '../lib/grid/formatter.js';
import { parseGrid } from '../lib/grid/parser.js';
import { ParseError } from '../lib/parsing/parse-error.js';
import { formatDigit, parseDecimalInteger } from '../lib/puzzle-numbers.js';
import {
	CartesianGridGraph,
	CartesianGridPuzzle,
	ContextExtended,
	createVertexValueModel,
	createLatticeGrid,
	createLatticeSceneRenderer,
	DualGraph,
	type DualGraphTypes,
	createValueDecoder,
	type LatticeGraphTypes,
	type CartesianGraphTypes,
	type ConcreteGraphTypes,
	type PlanarGraph,
	type ForceGetMap,
	type Arith,
	type CartesianScene,
	type PuzzleDefinition,
	variable,
	Point,
	Vector,
	type FaceGridSizeProps,
	type GridVertex,
	type SceneMark,
	type Solver,
	type VertexValueModel,
	type VertexValueSolution,
} from '../lib/index.js';

export interface FillominoPuzzleProps extends FaceGridSizeProps {
	givens: ConstructionGiven[];
}

interface Given {
	vertex: GridVertex;
	value: number;
}

/**
 * @remarks
 * Used only prior to constructing a {@link FillominoPuzzle}.
 *
 * {@link Given} is more convenient to work with once the grid has been constructed.
 */
interface ConstructionGiven {
	coord: Point;
	value: number;
}

type FillominoModel = VertexValueModel<number>;

type FillominoSolution = VertexValueSolution<number>;

export class FillominoPuzzle extends CartesianGridPuzzle<FillominoSolution> {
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
		registerPuzzle({
			name: 'Fillomino',
			instructions: 'Enter a rectangular grid of numeric cell clues.',
			parser: FillominoPuzzle,
			variants: [
				fillominoVariant(
					'hexagonal',
					` | 2 .
< . 3 1
 > 3 .`
				),
				fillominoVariant(
					'triangular',
					`* - * - *
~ ~ 3 ~ ~
~ . . . ~
2 . . . 3`
				),
			],
		});
	}

	#givens: Given[];
	#cellGrid: CartesianGridGraph;

	constructor(props: FillominoPuzzleProps) {
		super(props);

		this.#cellGrid = new CartesianGridGraph({
			vertexWidth: props.faceWidth,
			vertexHeight: props.faceHeight,
		});
		this.#givens = props.givens.map((p) => ({
			vertex: this.#cellGrid.getVertex(p.coord),
			value: p.value,
		}));
		for (const given of this.#givens) {
			if (!given.vertex.isInBounds()) {
				throw new Error(`Given at ${given.vertex} is out of bounds`);
			}
		}
	}

	/**
	 * @param text Text representation of the Fillomino puzzle grid.
	 */
	public static fromText(text: string) {
		const document = parseGrid(text, 'square', 1);
		const { rows } = document.layers[0];
		const givens: ConstructionGiven[] = [];
		for (const { address, slots } of gridCells(document)) {
			const value = parseClue(text, slots[0]);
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

	static preview(text: string) {
		return FillominoPuzzle.fromText(text).#renderScene();
	}

	static format(text: string) {
		return formatGrid(parseGrid(text, 'square', 1));
	}

	#renderScene(solution?: FillominoSolution): CartesianScene {
		const givens = new Map(
			this.#givens.map(({ vertex, value }) => [vertex, value])
		);
		const marks: SceneMark[] = [];
		for (const [vertex, value] of solution ?? givens) {
			const [x, y] = vertex.center.add([1, 1]);
			const layer = givens.has(vertex) ? 'given' : 'answer';
			marks.push({ kind: 'number', x, y, layer, value });
			if (!solution) {
				continue;
			}
			for (const side of ['right', 'bottom'] as const) {
				const neighbor = side === 'right' ? vertex.right : vertex.down;
				if (neighbor.isInBounds() && value !== solution.get(neighbor)) {
					marks.push({ kind: 'border', side, x, y, layer: 'answer' });
				}
			}
		}
		return {
			type: 'square',
			faceWidth: this.#cellGrid.vertexWidth,
			faceHeight: this.#cellGrid.vertexHeight,
			marks,
		};
	}

	public override build(
		context: ContextExtended<string>,
		solver: Solver<string>
	): FillominoModel {
		const grid = this.#cellGrid;
		const max = grid.vertexWidth * grid.vertexHeight;
		const model = createVertexValueModel(
			context,
			solver,
			{ grid, output: this.output },
			{
				values: Array.from({ length: max }, (_, i) => i + 1),
				bind: (output, vertex, binding) => {
					const faceCenter = vertex.center.add(new Vector(1, 1));
					const face = this.grid.getFromCenter(faceCenter);
					if (face.type === 'face') {
						output.faces.set(face, binding);
					}
				},
			}
		);
		model.renderScene = (solution) => this.#renderScene(solution);

		addRegionConstraints<CartesianGraphTypes>(
			context,
			solver,
			grid,
			model.variables,
			this.#givens
		);
		for (const edge of grid.edges()) {
			const [start, end] = edge.vertices;
			const first = model.variables.forceGet(start);
			const second = model.variables.forceGet(end);
			const outputCenter = edge.center.add(new Vector(1, 1));
			const outputObject = this.grid.getFromCenter(outputCenter);
			if (outputObject.type !== 'edge') {
				continue;
			}
			const glyph = edge.isHorizontal ? '|' : '-';
			model.output.edges.set(
				outputObject,
				variable(
					first.neq(second),
					(assignment) => context.isTrue(assignment),
					(boundary) => (boundary ? glyph : ' ')
				)
			);
		}
		return model;
	}
}

function addRegionConstraints<G extends ConcreteGraphTypes<G>>(
	context: ContextExtended<string>,
	solver: Solver<string>,
	grid: PlanarGraph<G>,
	vertexNumbers: ForceGetMap<G['vertex'], Arith<string>>,
	givens: Iterable<{ vertex: G['vertex']; value: number }>
) {
	const { Implies } = context;
	// Idea behind constraints:
	// - Each region is given a spanning tree. WLOG, the minimum index vertex is chosen to be the root.
	// - Region sizes can be enforced via local constraints by summing outdegrees of children in that spanning tree
	// - Each vertex is associated with the root of its component, which allows enforcing adjacent cells are only given
	//   the same number when they are part of the same component.
	const graphConstraints = context.graphConstraints<G>(grid);
	const { edgeIndicators, subtreeSizes, rootAssignments } =
		graphConstraints.treeStructureVariables();

	// Solution agrees with provided constraints.
	for (const { vertex, value } of givens) {
		solver.add(vertexNumbers.forceGet(vertex).eq(value));
	}

	const inDegree = (v: G['vertex']) =>
		graphConstraints.inDegree(v, edgeIndicators);

	for (const vertex of grid.vertices()) {
		solver.add(
			// The root of the tree must have its vertex count equal to its assigned number in the fillomino grid.
			Implies(
				inDegree(vertex).eq(0),
				subtreeSizes.forceGet(vertex).eq(vertexNumbers.forceGet(vertex))
			)
		);
	}

	for (const edge of grid.directedEdges()) {
		solver.add(
			// All vertices that are part of the same tree must be assigned the same number in the fillomino grid.
			Implies(
				edgeIndicators.forceGet(edge).eq(1),
				vertexNumbers
					.forceGet(edge.from)
					.eq(vertexNumbers.forceGet(edge.to))
			),
			// If two adjacent cells have the same number in the grid, they also have the same tree root.
			Implies(
				vertexNumbers
					.forceGet(edge.from)
					.eq(vertexNumbers.forceGet(edge.to)),
				rootAssignments
					.forceGet(edge.from)
					.eq(rootAssignments.forceGet(edge.to))
			)
		);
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

type FillominoGraph =
	| LatticeGraphTypes
	| LatticeGraphTypes<TriangleRepresentative>;
type FillominoFace = FillominoGraph['face'];
type FillominoValues = ReadonlyMap<FillominoFace, number>;

function parseBoard(text: string, type: CellGridType) {
	const document = parseGrid(text, type, 1);
	const grid = createLatticeGrid(document);
	const givens = new Map<FillominoFace, number>();
	for (const [face, [cell]] of grid.cells) {
		const value = parseClue(text, cell);
		if (value !== undefined) {
			givens.set(face, value);
		}
	}
	const renderScene = createLatticeSceneRenderer(grid, {
		tiles(face, solution: FillominoValues | undefined) {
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
	return { document, grid, givens, renderScene };
}

function fillominoVariant(type: CellGridType, example: string): GridVariant {
	return {
		type,
		instructions: 'Enter numeric cell clues.',
		parser: {
			example,
			format: (text) => formatGrid(parseGrid(text, type, 1)),
			preview: (text) => parseBoard(text, type).renderScene(undefined),
			fromText: (text) => createRegionPuzzle(parseBoard(text, type)),
		},
	};
}

function createRegionPuzzle({
	grid,
	document,
	givens,
	renderScene,
}: ReturnType<typeof parseBoard>): PuzzleDefinition<string, FillominoValues> {
	return {
		build(context, solver) {
			const dual = new DualGraph<FillominoGraph>(grid.patch);
			const variables = context.ints(dual.vertices(), {
				min: 1,
				max: grid.cells.size,
				name: 'cell',
			});
			const decode = createValueDecoder(
				Array.from({ length: grid.cells.size }, (_, i) => i + 1)
			);
			addRegionConstraints<DualGraphTypes<FillominoGraph>>(
				context,
				solver,
				dual,
				variables,
				Array.from(givens, ([face, value]) => ({
					vertex: dual.getVertex(face),
					value,
				}))
			);
			return {
				keyAssignments: [...variables.values()],
				renderScene,
				decodeSolution: (assignment) =>
					new Map(
						Array.from(variables, ([vertex, v]) => [
							vertex.primal,
							decode(assignment.eval(v, true)),
						])
					),
				output: {
					resolve(assignment) {
						const replacements = new Map<GridCell, string>();
						for (const [face, [cell]] of grid.cells) {
							const variable = variables.forceGet(
								dual.getVertex(face)
							);
							const value = decode(
								assignment.eval(variable, true)
							);
							replacements.set(cell, formatDigit(value));
						}
						return formatGrid(document, replacements);
					},
				},
			};
		},
	};
}
