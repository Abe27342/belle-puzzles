import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument, GridType } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { CenterPathPuzzle } from '../lib/grid/path-puzzle.js';
import {
	materializeRoomBoard,
	roomCounts,
	type RoomBoard,
	type BoardFace,
	type ContextExtended,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

export class CountryRoadPuzzle<
	G extends GridType = 'square'
> extends CenterPathPuzzle<G> {
	static readonly registration = registerGridPuzzle({
		name: 'Country Road',
		instructions:
			'Enter two equally sized grids separated by a blank line: room labels first, then at most one visited-cell count per room. Use dots for empty clues.',
		parser: CountryRoadPuzzle,
		layerCount: 2,
		grids: {
			square: {
				// https://www.gmpuzzles.com/blog/2017/02/country-road-bryce-herdt/
				example: `AAABBBBAAA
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
.....3....`,
			},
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
	readonly roomClues: ReturnType<typeof roomCounts<G>>;

	constructor(rooms: RoomBoard<G>) {
		super(
			rooms.board,
			rooms.givens,
			(value) => ({ kind: 'corner-number', value }),
			rooms.partition
		);
		this.roomClues = roomCounts(rooms);
	}

	static fromGrid<T extends GridType>(document: GridDocument<T>) {
		return new CountryRoadPuzzle<T>(materializeRoomBoard(document));
	}

	static fromText(text: string) {
		return CountryRoadPuzzle.fromGrid(parseGrid(text, 'square', 2));
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = this.roomLoopModel(context, solver, this.partition);
		const { rooms, used } = model;
		for (const [room, clue] of this.roomClues) {
			solver.add(context.Exactly(room.map(used), clue.value));
		}

		// Two adjacent unused cells must be part of the same room.
		for (const { crossings } of rooms.edges()) {
			for (const {
				vertices: [u, v],
			} of crossings) {
				solver.add(used(v.primal).or(used(u.primal)));
			}
		}
		return model;
	}
}
