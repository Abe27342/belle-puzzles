import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { RoomShadingPuzzle } from '../lib/grid/room-models.js';
import {
	blackCellsIndependent,
	Shade,
	cellsConnected,
} from '../lib/grid/shading.js';
import {
	materializeRoomBoard,
	sightLines,
	withRoomTextOutput,
	type ContextExtended,
	type Solver,
} from '../lib/index.js';

export class HeyawakePuzzle extends RoomShadingPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Heyawake',
		instructions:
			'Enter two equally sized grids separated by a blank line: room labels first, then at most one shaded-cell count per room. Use dots for empty clues.',
		parser: HeyawakePuzzle,
		layerCount: 2,
		grids: {
			square: {
				// https://en.wikipedia.org/wiki/Heyawake
				example: `AABBC
AACCD
BDCCD
BDCCD
BDCCD

1....
..4..
2....
.....
.....`,
			},
			hexagonal: {
				example: ` | A B C
< A A B C
 > B B D

 | 1 2 0
< . . . .
 > . . .`,
			},
			triangular: {
				example: `* - * - *
A A A A B
C C C B B
D C B B E

* - * - *
0 . . . 0
2 . . . .
1 . . . .`,
			},
		},
	});

	static fromGrid(document: GridDocument) {
		return new HeyawakePuzzle(materializeRoomBoard(document));
	}

	static fromText(text: string) {
		return this.fromGrid(parseGrid(text, 'square', 2));
	}

	build(context: ContextExtended<string>, solver: Solver<string>) {
		const model = this.createModel(context, solver);
		solver.add(blackCellsIndependent(context, this.board, model));
		solver.add(cellsConnected(context, this.board, model, Shade.White));
		solver.add(this.roomCountConstraints(context, model));

		// A white run cannot cross two room borders. It suffices to break
		// the shortest span containing each consecutive pair of crossings.
		for (const line of sightLines(this.board).lines()) {
			let previous: number | undefined;
			for (let i = 1; i < line.length; i++) {
				if (this.rooms.partition.sameRoom(line[i - 1], line[i])) {
					continue;
				}
				if (previous !== undefined) {
					solver.add(
						context.Some(
							line.slice(previous - 1, i + 1).map(model.isBlack)
						)
					);
				}
				previous = i;
			}
		}
		return withRoomTextOutput(this.rooms, model);
	}
}
