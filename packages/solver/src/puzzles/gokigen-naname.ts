import { registerPuzzle } from '../catalog.js';
import {
	Bool,
	PreviewPuzzle,
	constant,
	createCellValueModel,
	Direction,
	ensureNonEmpty,
	GridFace,
	parseNumber,
	parseVertexClues,
	Point,
	type ContextExtended,
	type CellValueSolution,
	type GridVertex,
	type CartesianScene,
	type Solver,
	type VertexGridSizeProps,
	rectangularBoard,
} from '../lib/index.js';

enum Slash {
	Forward,
	Backward,
}

interface GokigenNanamePuzzleProps extends VertexGridSizeProps {
	clues: { coord: Point; degree: number }[];
}

export class GokigenNanamePuzzle extends PreviewPuzzle<
	CellValueSolution<Slash>
> {
	// https://en.wikipedia.org/wiki/Gokigen_Naname
	static readonly example = `
.0...02....
..21.3.31.1
0.1421..23.
..2..222.2.
....3..3221
.3.....2.3.
1.2..23..2.
..4.11.1.11
.3..4......
0223..22320
....1..1...
`.trim();

	static {
		registerPuzzle({
			name: 'Gokigen Naname',
			aliases: ['Slant'],
			instructions: 'Enter a rectangular grid of vertex clues (0-4).',
			parser: GokigenNanamePuzzle,
		});
	}
	readonly #clues = new Map<GridVertex, number>();

	constructor(props: GokigenNanamePuzzleProps) {
		super(rectangularBoard(props));
		for (const edge of this.grid.edges()) {
			this.output.edges.set(edge, constant(' '));
		}
		for (const { coord, degree } of props.clues) {
			const vertex = this.grid.getVertex(coord);
			if (!vertex.isInBounds()) {
				throw new Error(`Clue at ${coord} is out of bounds`);
			}
			if (!Number.isInteger(degree) || degree < 0 || degree > 4) {
				throw new Error(`Expected a clue from 0 to 4 at ${coord}`);
			}
			this.#clues.set(vertex, degree);
			this.output.vertices.set(vertex, constant(String(degree)));
		}
	}

	/** One character per vertex: 0-4 for clues, or a dot for no clue. */
	public static fromText(text: string) {
		const { givens, ...size } = parseVertexClues(text, ([value], coord) =>
			parseNumber(value, coord)
		);
		return new GokigenNanamePuzzle({
			...size,
			clues: givens.map(({ coord, value: degree }) => ({
				coord,
				degree,
			})),
		});
	}

	preview(): CartesianScene {
		const { faceWidth, faceHeight } = this.grid;
		const marks = Array.from(this.#clues, ([vertex, value]) => {
			const [x, y] = vertex.center;
			return {
				kind: 'vertex-number',
				x,
				y,
				layer: 'given',
				value,
			} as const;
		});
		return { type: 'square', faceWidth, faceHeight, marks };
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createCellValueModel(context, solver, this, {
			values: [Slash.Forward, Slash.Backward],
			glyphs: { [Slash.Forward]: '╱', [Slash.Backward]: '╲' },
		});
		model.renderScene = (solution) => {
			const scene = this.preview();
			for (const [face, slash] of solution) {
				const forward = slash === Slash.Forward;
				const [x, y] = face.center.add([forward ? 1 : -1, -1]);
				scene.marks.push({
					kind: 'vertex-line',
					x,
					y,
					layer: 'answer',
					direction: forward ? 'down-left' : 'down-right',
				});
			}
			return scene;
		};

		const faceVariables = model.variables;

		const touches = (face: GridFace, vertex: GridVertex): Bool<string> => {
			const variable = faceVariables.forceGet(face);
			const faceToVertex = vertex.center.subtract(face.center).scale(2);
			if (
				[Direction.NW, Direction.SE].some((dir) =>
					faceToVertex.equals(dir)
				)
			) {
				return variable.eq(Slash.Backward);
			}
			if (
				[Direction.NE, Direction.SW].some((dir) =>
					faceToVertex.equals(dir)
				)
			) {
				return variable.eq(Slash.Forward);
			}

			throw new Error('Invalid use of touches');
		};

		const areConnected = (
			vertex1: GridVertex,
			vertex2: GridVertex
		): Bool<string> => {
			const direction = vertex2.center.subtract(vertex1.center);
			if (
				!Direction.interCardinals.some((dir) => dir.equals(direction))
			) {
				throw new Error('Vertices are not connected by a diagonal');
			}

			const commonFace = this.grid.getFace(
				Point.center(vertex1.center, vertex2.center),
				'doubleGrid'
			);
			return touches(commonFace, vertex1); // This also implies it touches vertex 2.
		};

		for (const [vertex, degree] of this.#clues) {
			solver.add(
				context.Exactly(
					Array.from(vertex.incidentFaces()).map((face) =>
						touches(face, vertex)
					),
					degree
				)
			);
		}

		const vertexRanks = context.ints(this.grid.vertices(), {
			min: 1,
			max: this.grid.vertexHeight * this.grid.vertexWidth,
		});

		for (const vertex of this.grid.vertices()) {
			const vertexRank = vertexRanks.forceGet(vertex);
			solver.add(
				context.AtMost(
					ensureNonEmpty(
						Array.from(
							Direction.interCardinals,
							(direction): Bool<string> => {
								const diagonalNeighbor =
									vertex.translate(direction);
								if (!diagonalNeighbor.isInBounds()) {
									return context.off;
								}

								return vertexRanks
									.forceGet(diagonalNeighbor)
									.le(vertexRank)
									.and(
										areConnected(vertex, diagonalNeighbor)
									);
							}
						)
					),
					1
				)
			);
		}

		return model;
	}
}
