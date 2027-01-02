import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { RoomShadingPuzzle } from '../lib/grid/room-models.js';
import { cellsConnected, maxSameColorRun, Shade } from '../lib/grid/shading.js';
import {
	materializeRoomBoard,
	sightLines,
	withRoomTextOutput,
	type ContextExtended,
	type Solver,
} from '../lib/index.js';

export class AqrePuzzle extends RoomShadingPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Aqre',
		parser: AqrePuzzle,
		layerCount: 2,
		instructions:
			'Enter room labels, a blank line, then a matching grid with at most one shaded-cell count per room. Use dots for empty clues.',
		grids: {
			square: {
				example: `AABB
AACC
DDEE
FFFF

3.2.
..0.
1.0.
1...`,
			},
		},
	});

	static fromGrid(document: GridDocument<'square'>) {
		return new AqrePuzzle(materializeRoomBoard(document));
	}
	static fromText(text: string) {
		return this.fromGrid(parseGrid(text, 'square', 2));
	}

	build(context: ContextExtended<string>, solver: Solver<string>) {
		const model = this.createModel(context, solver);
		solver.add(cellsConnected(context, this.board, model, Shade.Black));
		solver.add(this.roomCountConstraints(context, model));

		for (const line of sightLines(this.board).lines()) {
			solver.add(maxSameColorRun(context, line, model.isBlack, 3));
		}
		return withRoomTextOutput(this.rooms, model);
	}
}
