import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { createShadingModel, Shade } from '../lib/grid/shading.js';
import {
	bindRoomBorders,
	materializeRooms,
	renderCellGivens,
	withBoardTextOutput,
	type BoardFace,
	type ContextExtended,
	type ParsedBoard,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

export class NorinoriPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Norinori',
		instructions:
			'Enter room labels. Shade two cells per room. Each shaded cell must share an edge with exactly one shaded cell, possibly across a room border.',
		parser: NorinoriPuzzle,
		grids: {
			square: {
				example: `AABB
ACCB
ACDB
DDDD`,
			},
			hexagonal: {
				example: ` | A A B B B`,
			},
			triangular: {
				example: `* - * - *
A A A B B`,
			},
		},
	});

	constructor(
		readonly board: ParsedBoard,
		readonly partition: PolyominoRooms<BoardFace>
	) {}

	static fromGrid(document: GridDocument) {
		const { board, partition } = materializeRooms(document);
		return new NorinoriPuzzle(board, partition);
	}

	static fromText(text: string) {
		return this.fromGrid(parseGrid(text, 'square', 1));
	}

	get cellGivens() {
		return { rooms: this.partition };
	}

	preview() {
		return renderCellGivens(this.board, this.cellGivens);
	}

	build(context: ContextExtended<string>, solver: Solver<string>) {
		const { board, partition } = this;
		const model = createShadingModel(context, solver, this, () => '.');
		const shaded = (face: BoardFace) =>
			model.variables.forceGet(face).eq(Shade.Black);
		for (const room of partition.rooms) {
			solver.add(context.Exactly(room.map(shaded), 2));
		}
		for (const face of board.graph.faces()) {
			const neighbors = Array.from(face.neighbors(), shaded);
			solver.add(
				context.Implies(shaded(face), context.Exactly(neighbors, 1))
			);
		}
		if (board.gridType === 'square') {
			bindRoomBorders(board.graph, partition, model.output);
		}
		return withBoardTextOutput(board, model);
	}
}
