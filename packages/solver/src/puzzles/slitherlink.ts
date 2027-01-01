import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument, GridType } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { PathPuzzle } from '../lib/grid/path-puzzle.js';
import { clueError, numericGivens } from '../lib/puzzle-numbers.js';
import {
	materializeBoard,
	numericTile,
	type BoardGraphTypes,
	type ParsedBoard,
	type Solver,
	ContextExtended,
} from '../lib/index.js';

export class SlitherlinkPuzzle<
	G extends GridType = 'square'
> extends PathPuzzle<G, BoardGraphTypes<G>['edge']> {
	// https://en.wikipedia.org/wiki/Slitherlink
	static readonly example = `
....0.
33..1.
..12..
..20..
.1..11
.2....
`.trim();

	static readonly registration = registerGridPuzzle({
		name: 'Slitherlink',
		aliases: ['Fences', 'Takegaki'],
		instructions:
			'Enter the number of loop sides per cell. Use ~ for a missing cell.',
		parser: SlitherlinkPuzzle,
		grids: {
			square: {
				example: SlitherlinkPuzzle.example,
				instructions:
					'Enter single-digit cell clues (0-4). Use ~ for a missing cell.',
			},
			hexagonal: {
				example: ` | 3 3
< 3 0 3
 > 3 3`,
			},
			triangular: {
				example: `* - *
1 1 1
1 1 1`,
			},
		},
	});

	constructor(board: ParsedBoard<G>) {
		const givens = numericGivens(board);
		super(board, givens, numericTile, 'along', (edge) => edge);
		for (const [face, count] of givens) {
			const max = [...face.incidentEdges()].length;
			if (count > max) {
				const { x, y } = face.address;
				throw clueError(
					board,
					face,
					`Slitherlink clue at ${x},${y} must be 0-${max}`
				);
			}
		}
	}

	static fromGrid<T extends GridType>(document: GridDocument<T>) {
		return new SlitherlinkPuzzle<T>(materializeBoard(document));
	}

	static fromText(text: string) {
		return SlitherlinkPuzzle.fromGrid(parseGrid(text, 'square', 1));
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = this.indicators(context, solver, this.grid.edges());
		const edgeVariables = model.variables;

		for (const [face, count] of this.givens) {
			const adjacentFaceVariables = [...face.incidentEdges()].map((e) =>
				edgeVariables.forceGet(e)
			);
			solver.add(context.SumArray(adjacentFaceVariables).eq(count));
		}

		// Pick an arbitrary nonzero constraint to use for the minimalEnabledVariables.
		const given = [...this.givens].find(([, count]) => count > 0)?.[0];
		solver.add(
			context
				.graphConstraints<BoardGraphTypes<G>>(this.grid)
				.isConnectedLoop(
					edgeVariables,
					given?.incidentEdges() ?? this.grid.edges()
				)
		);
		return model;
	}
}
