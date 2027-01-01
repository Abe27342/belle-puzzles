import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument, GridType } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { CenterPathPuzzle } from '../lib/grid/path-puzzle.js';
import { clueError, numericGivens } from '../lib/puzzle-numbers.js';
import {
	materializeBoard,
	type ParsedBoard,
	type BoardFace,
	type Solver,
	ContextExtended,
	getOrCreate,
} from '../lib/index.js';

export class NumberlinkPuzzle<
	G extends GridType = 'square'
> extends CenterPathPuzzle<G> {
	// https://en.wikipedia.org/wiki/Numberlink
	static readonly example = `
...4...
.3..25.
...31..
...5...
.......
..1....
2...4..
`.trim();

	static readonly registration = registerGridPuzzle({
		name: 'Numberlink',
		instructions: 'Enter paired cell clues. Use ~ for a missing cell.',
		parser: NumberlinkPuzzle,
		grids: {
			square: { example: NumberlinkPuzzle.example },
			hexagonal: {
				example: ` | 1 . .
< . 2 . .
 > 2 . 1`,
			},
			triangular: {
				example: `* - * - *
1 . . . .
2 . . 2 1`,
			},
		},
	});

	readonly #pathToFaces = new Map<number, BoardFace<G>[]>();

	constructor(board: ParsedBoard<G>) {
		const givens = numericGivens(board);
		super(board, givens, (value) => ({
			kind: 'circle',
			fill: 'white',
			value,
		}));
		for (const [face, assignment] of givens) {
			getOrCreate(this.#pathToFaces, assignment, () => []).push(face);
		}

		for (const [assignment, faces] of this.#pathToFaces) {
			if (faces.length !== 2) {
				throw clueError(
					board,
					faces[2] ?? faces[0],
					`Numberlink assignment ${assignment} must appear exactly twice`
				);
			}
		}
	}

	static fromGrid<T extends GridType>(document: GridDocument<T>) {
		return new NumberlinkPuzzle<T>(materializeBoard(document));
	}

	static fromText(text: string) {
		return NumberlinkPuzzle.fromGrid(parseGrid(text, 'square', 1));
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = this.pathModel(context, solver);
		const edgeVariables = model.variables;

		const pathAssignments = context.ints<BoardFace<G>>(this.grid.faces(), {
			min: 0,
			max: this.#pathToFaces.size - 1,
		});

		// Each path should have all its faces assigned to the same group.
		const starts = new Set<BoardFace<G>>();
		for (const [i, faces] of [...this.#pathToFaces.values()].entries()) {
			starts.add(faces[0]);
			for (const face of faces) {
				solver.add(pathAssignments.forceGet(face).eq(i));
			}
		}

		const { Implies } = context;
		// Edges connecting two faces imply that the faces belong to the same path.
		for (const edge of model.dual.edges()) {
			const [a, b] = edge.vertices.map((v) =>
				pathAssignments.forceGet(v.primal)
			);
			solver.add(Implies(edgeVariables.forceGet(edge).eq(1), a.eq(b)));
		}

		// A strictly descending sequence of selected links must reach a start.
		// Connectivity by label alone would allow detached cycles of the same color.
		const rank = context.ints(model.dual.vertices(), {
			min: 0,
			max: this.board.cells.size,
		});
		for (const vertex of model.dual.vertices()) {
			if (!starts.has(vertex.primal)) {
				solver.add(
					context.Or(
						...Array.from(vertex.outgoingEdges(), (edge) =>
							edgeVariables
								.forceGet(edge.toUndirected())
								.eq(1)
								.and(
									rank
										.forceGet(edge.to)
										.lt(rank.forceGet(vertex))
								)
						)
					)
				);
			}
			const incident = Array.from(vertex.incidentEdges(), (edge) =>
				edgeVariables.forceGet(edge).eq(1)
			);
			solver.add(
				context.Exactly(
					incident,
					this.givens.has(vertex.primal) ? 1 : 2
				)
			);
		}

		return model;
	}
}
