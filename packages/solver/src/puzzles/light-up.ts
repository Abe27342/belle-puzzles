import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { clueError, parseDecimalInteger } from '../lib/puzzle-numbers.js';
import {
	createCellValueModel,
	materializeBoard,
	outputFactories,
	renderCellGivens,
	sightLines,
	wallClues,
	withBoardTextOutput,
	type BoardFace,
	type ContextExtended,
	type ParsedBoard,
	type Solver,
} from '../lib/index.js';

export class LightUpPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Light Up',
		aliases: ['Akari'],
		instructions:
			'Use dots for open cells and # for walls. A numbered wall counts bulbs sharing an edge with it.',
		parser: LightUpPuzzle,
		grids: {
			square: {
				example: `#..#.....#
.......#..
.3....0...
..2..#...1
...10#....
....1##...
#...2..2..
...#....#.
..1.......
0.....1..0`,
			},
			hexagonal: {
				example: ` | . 2 .
< . . 2 .
 > . . #`,
			},
			triangular: {
				example: `* - * - *
. . . . .
. . . . 2
1 . . # .`,
			},
		},
	});

	readonly walls = new Map<BoardFace, number | null>();
	constructor(readonly board: ParsedBoard) {
		for (const [face, [cell]] of board.cells) {
			if (cell.value === '.') {
				continue;
			}
			const count =
				cell.value === '#' ? null : parseDecimalInteger(cell.value);
			const max = [...face.incidentEdges()].length;
			if (count === undefined || (count !== null && count > max)) {
				throw clueError(
					board,
					face,
					`Light Up wall must be 0-${max} or #.`
				);
			}
			this.walls.set(face, count);
		}
	}

	static fromGrid(document: GridDocument) {
		return new LightUpPuzzle(materializeBoard(document));
	}

	static fromText(text: string) {
		return this.fromGrid(parseGrid(text, 'square', 1));
	}

	get cellGivens() {
		return { clues: wallClues(this.walls) };
	}

	preview() {
		return renderCellGivens(this.board, this.cellGivens);
	}

	build(context: ContextExtended<string>, solver: Solver<string>) {
		const { board, walls, cellGivens } = this;
		const output =
			board.gridType === 'square'
				? outputFactories.faceOnlyGrid(board.graph)
				: undefined;
		const model = createCellValueModel(
			context,
			solver,
			{ board, output, cellGivens },
			{
				values: [0, 1],
				glyphs: (face) => ({
					0: walls.has(face) ? String(walls.get(face) ?? '#') : '.',
					1: 'o',
				}),
				scene: {
					tile: (bulb) =>
						bulb
							? { kind: 'circle', fill: 'white' }
							: { kind: 'blank' },
				},
			}
		);
		const bulb = (face: BoardFace) => model.variables.forceGet(face);
		const lines = sightLines(board);
		for (const face of board.cells.keys()) {
			const count = walls.get(face);
			if (count !== undefined) {
				solver.add(bulb(face).eq(0));
				if (count !== null) {
					solver.add(
						context
							.SumArray([...face.neighbors()].map(bulb))
							.eq(count)
					);
				}
				continue;
			}
			const sources = new Set([face]);
			for (const ray of lines.rays(face)) {
				for (const neighbor of ray) {
					if (walls.has(neighbor)) {
						break;
					}
					sources.add(neighbor);
				}
			}
			const lit = context.SumArray([...sources].map(bulb));
			solver.add(
				// Every open cell must be illuminated.
				lit.gt(0),
				// A bulb illuminates itself and must not see any other bulb.
				context.Implies(bulb(face).eq(1), lit.eq(1))
			);
		}
		return withBoardTextOutput(board, model);
	}
}
