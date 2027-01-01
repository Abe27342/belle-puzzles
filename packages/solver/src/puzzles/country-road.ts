import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument, GridType } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { CenterPathPuzzle } from '../lib/grid/path-puzzle.js';
import { clueError, numericGivens } from '../lib/puzzle-numbers.js';
import {
	materializeBoard,
	partitionRooms,
	type ParsedBoard,
	type BoardFace,
	type ContextExtended,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

export class CountryRoadPuzzle<
	G extends GridType = 'square'
> extends CenterPathPuzzle<G> {
	// https://www.gmpuzzles.com/blog/2017/02/country-road-bryce-herdt/
	static readonly example = `
AAABBBBAAA
BCCCCDDDDB
BCCCCDDDDB
DDDAAAACCC
DDDAAAACCC
BCCCCDDDDB
BCCCCDDDDB
AAABBBBAAA
AAABBBBAAA
DCCCCDDDDC

1......2..
..........
..........
...1......
..........
.........1
..........
3.........
..........
.....3....
`.trim();

	static readonly registration = registerGridPuzzle({
		name: 'Country Road',
		instructions:
			'Enter two equally sized grids separated by a blank line: room labels first, then at most one visited-cell count per room. Use dots for empty clues.',
		parser: CountryRoadPuzzle,
		layerCount: 2,
		grids: {
			square: { example: CountryRoadPuzzle.example },
			hexagonal: {
				example: ` | A A
< B ~ C
 > B C

 | 2 .
< 2 ~ 2
 > . .`,
			},
			triangular: {
				example: `* - *
A A B
C C B

* - *
2 . 2
2 . .`,
			},
		},
	});

	declare readonly partition: PolyominoRooms<BoardFace<G>>;
	readonly roomClues = new Map<
		readonly BoardFace<G>[],
		{ face: BoardFace<G>; value: number }
	>();

	constructor(board: ParsedBoard<G>) {
		const partition = partitionRooms<G>(
			board,
			(face) => board.cells.get(face)![0].value
		);
		super(
			board,
			numericGivens(board, 1),
			(value) => ({ kind: 'corner-number', value }),
			partition
		);
		for (const [face, value] of this.givens) {
			const room = this.partition.roomOf(face);
			if (this.roomClues.has(room)) {
				throw clueError(board, face, 'Multiple clues for the room', 1);
			}
			this.roomClues.set(room, { face, value });
		}
	}

	static fromGrid<T extends GridType>(document: GridDocument<T>) {
		return new CountryRoadPuzzle<T>(materializeBoard(document));
	}

	static fromText(text: string) {
		return CountryRoadPuzzle.fromGrid(parseGrid(text, 'square', 2));
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = this.pathModel(context, solver);

		const { dual, variables } = model;
		const { isConnectedLoop, degree } = model.constraints;
		const used = (face: BoardFace<G>) =>
			degree(dual.getVertex(face), variables).eq(2);
		let smallestRoom: readonly BoardFace<G>[] = [];
		for (const room of this.partition.rooms) {
			const crossings = room.flatMap((face) =>
				[...dual.getVertex(face).outgoingEdges()]
					.filter(
						(edge) => !this.partition.sameRoom(face, edge.to.primal)
					)
					.map((edge) => variables.forceGet(edge.toUndirected()))
			);
			solver.add(context.SumArray(crossings).eq(2));
			const clue = this.roomClues.get(room);
			if (clue) {
				solver.add(context.Exactly(room.map(used), clue.value));
			}

			// We track the smallest room to use it as a minimal set for the connected loop constraint.
			if (
				room.length < smallestRoom.length ||
				smallestRoom.length === 0
			) {
				smallestRoom = room;
			}
		}

		solver.add(
			isConnectedLoop(
				variables,
				smallestRoom.flatMap((face) => [
					...dual.getVertex(face).incidentEdges(),
				])
			)
		);

		// Two adjacent unused cells must be part of the same room.
		for (const {
			vertices: [u, v],
		} of dual.edges()) {
			if (!this.partition.sameRoom(v.primal, u.primal)) {
				solver.add(used(v.primal).or(used(u.primal)));
			}
		}
		return model;
	}
}
