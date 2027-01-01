import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import {
	blackCellsIndependent,
	createShadingModel,
	Shade,
	whiteCellsConnected,
} from '../lib/grid/shading.js';
import { clueError, numericGivens } from '../lib/puzzle-numbers.js';
import {
	ensureNonEmpty,
	getOrCreate,
	materializeBoard,
	numericTile,
	renderCellGivens,
	sightLines,
	withBoardTextOutput,
	type BoardFace,
	type ContextExtended,
	type ParsedBoard,
	type Solver,
} from '../lib/index.js';

export class HitoriPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Hitori',
		instructions:
			'Enter a number in every cell. Unshaded numbers must be unique along each grid line.',
		parser: HitoriPuzzle,
		grids: {
			square: {
				// https://en.wikipedia.org/wiki/Hitori
				example: `48163257
36721654
23482861
41657735
72318512
35673184
64235478
87142356`,
			},
			hexagonal: {
				example: ` | 6 6 2
< 6 1 5 2
 > 6 1 3`,
			},
			triangular: {
				example: `* - * - *
3 4 6 5 2
3 2 1 3 2
2 4 5 5 4`,
			},
		},
	});

	readonly numbers: ReadonlyMap<BoardFace, number>;
	constructor(readonly board: ParsedBoard) {
		this.numbers = numericGivens(board);
		for (const face of board.cells.keys()) {
			if (!this.numbers.has(face)) {
				throw clueError(
					board,
					face,
					'Expected a number in every cell.'
				);
			}
		}
	}

	static fromGrid(document: GridDocument) {
		return new HitoriPuzzle(materializeBoard(document));
	}

	static fromText(text: string) {
		return this.fromGrid(parseGrid(text, 'square', 1));
	}

	get cellGivens() {
		return {
			clues: new Map(
				Array.from(this.numbers, ([face, value]) => [
					face,
					[numericTile(value)],
				])
			),
		};
	}

	preview() {
		return renderCellGivens(this.board, this.cellGivens);
	}

	build(context: ContextExtended<string>, solver: Solver<string>) {
		const model = createShadingModel(context, solver, this, (face) =>
			String(this.numbers.get(face))
		);
		solver.add(...blackCellsIndependent(context, this.board, model));
		solver.add(whiteCellsConnected(context, this.board, model));

		for (const line of sightLines(this.board).axes.flat()) {
			const groups = new Map<number, BoardFace[]>();
			for (const face of line) {
				getOrCreate(groups, this.numbers.get(face)!, () => []).push(
					face
				);
			}
			for (const group of groups.values()) {
				if (group.length > 1) {
					const white = group.map((face) =>
						model.variables.forceGet(face).eq(Shade.White)
					);
					solver.add(context.AtMost(ensureNonEmpty(white), 1));
				}
			}
		}
		return withBoardTextOutput(this.board, model);
	}
}
