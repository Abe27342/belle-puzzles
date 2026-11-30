import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridGraph,
	CartesianGridPuzzle,
	ContextExtended,
	createVertexValueModel,
	ensureNonEmpty,
	parseNumber,
	parseTextGrids,
	variable,
	Point,
	Vector,
	type FaceGridSizeProps,
	type GridVertex,
	type SceneMark,
	type Solver,
	type TextGridVisitor,
	type VertexValueModel,
	type VertexValueSolution,
} from '../lib/index.js';

export interface FillominoPuzzleProps extends FaceGridSizeProps {
	givens: ConstructionGiven[];
}

interface Given {
	vertex: GridVertex;
	/**
	 * Value of the Sudoku cell at this vertex.
	 */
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
...3 .   ...5
..83[10] ..5.
.3.. .   44..
13.3 .   .2..
.2.. 3   ..2.
..2. .   3.13
..44 .   ..3.
.4.. 4   33..
6... .   1...
`.trim();

	static {
		registerPuzzle({
			name: 'Fillomino',
			instructions: 'Enter a rectangular grid of numeric cell clues.',
			parser: FillominoPuzzle,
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
		const givens: ConstructionGiven[] = [];
		const visitor: TextGridVisitor = ([value], coord) => {
			givens.push({
				coord,
				value: parseNumber(value, coord),
			});
		};
		const { width, height } = parseTextGrids(text, visitor, {
			gridCount: 1,
		});

		return new FillominoPuzzle({
			faceWidth: width,
			faceHeight: height,
			givens,
		});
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
		const { Implies, Iff } = context;
		const givenVertices = new Set(this.#givens.map(({ vertex }) => vertex));
		model.renderScene = (solution) => {
			const marks: SceneMark[] = [];
			for (const [vertex, value] of solution) {
				const [x, y] = vertex.center.add([1, 1]);
				const layer = givenVertices.has(vertex) ? 'given' : 'answer';
				marks.push({ kind: 'number', x, y, layer, value });
				for (const side of ['right', 'bottom'] as const) {
					const neighbor =
						side === 'right' ? vertex.right : vertex.down;
					if (
						neighbor.isInBounds() &&
						value !== solution.get(neighbor)
					) {
						marks.push({
							kind: 'border',
							side,
							x,
							y,
							layer: 'answer',
						});
					}
				}
			}
			return {
				faceWidth: grid.vertexWidth,
				faceHeight: grid.vertexHeight,
				marks,
			};
		};

		// Idea behind constraints:
		// - Each region is given a spanning tree. WLOG, the minimum index vertex is chosen to be the root.
		// - Region sizes can be enforced via local constraints by summing outdegrees of children in that spanning tree
		// - Each vertex is associated with the root of its component, which allows enforcing adjacent cells are only given
		//   the same number when they are part of the same component.
		const vertexNumbers = model.variables;
		const graphConstraints = context.graphConstraints(grid);
		const { edgeIndicators, subtreeSizes, rootAssignments } =
			graphConstraints.treeStructureVariables();

		// Solution agrees with provided constraints.
		for (const { vertex, value } of this.#givens) {
			solver.add(vertexNumbers.forceGet(vertex).eq(value));
		}

		const inDegree = (v: GridVertex) =>
			graphConstraints.inDegree(v, edgeIndicators);

		for (const vertex of grid.vertices()) {
			solver.add(
				// The root of the tree must have its vertex count equal to its assigned number in the fillomino grid.
				Implies(
					inDegree(vertex).eq(0),
					subtreeSizes
						.forceGet(vertex)
						.eq(vertexNumbers.forceGet(vertex))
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

		for (const edge of grid.edges()) {
			const [start, end] = edge.vertices;
			const first = vertexNumbers.forceGet(start);
			const second = vertexNumbers.forceGet(end);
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
