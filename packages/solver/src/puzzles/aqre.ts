import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { blackCellsConnected } from '../lib/grid/connected-shading.js';
import { parseGrid } from '../lib/grid/parser.js';
import { createShadingModel, Shade } from '../lib/grid/shading.js';
import {
	cornerClues,
	materializeRoomBoard,
	renderCellGivens,
	roomCounts,
	sightLines,
	withRoomTextOutput,
	type BoardFace,
	type ContextExtended,
	type RoomBoard,
	type Solver,
} from '../lib/index.js';

export class AqrePuzzle {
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
	readonly roomClues: ReturnType<typeof roomCounts>;
	constructor(readonly rooms: RoomBoard) {
		this.roomClues = roomCounts(rooms);
	}
	static fromGrid(document: GridDocument<'square'>) {
		return new AqrePuzzle(materializeRoomBoard(document));
	}
	static fromText(text: string) {
		return this.fromGrid(parseGrid(text, 'square', 2));
	}
	get board() {
		return this.rooms.board;
	}
	get cellGivens() {
		return {
			rooms: this.rooms.partition,
			clues: cornerClues(this.roomClues.values()),
		};
	}
	preview() {
		return renderCellGivens(this.board, this.cellGivens);
	}
	build(context: ContextExtended<string>, solver: Solver<string>) {
		const model = createShadingModel(context, solver, this, () => '.');
		solver.add(blackCellsConnected(context, this.board, model));
		const black = (face: BoardFace) =>
			model.variables.forceGet(face).eq(Shade.Black);
		for (const [room, { value }] of this.roomClues) {
			solver.add(
				value > room.length
					? context.off
					: context.Exactly(room.map(black), value)
			);
		}
		for (const line of sightLines(this.board).axes.flat()) {
			for (let i = 0; i + 4 <= line.length; i++) {
				const cells = line.slice(i, i + 4).map(black);
				solver.add(context.Some(cells), context.All(cells).not());
			}
		}
		return withRoomTextOutput(this.rooms, model);
	}
}
