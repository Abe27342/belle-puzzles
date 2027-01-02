import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { Shade } from '../lib/grid/shading.js';
import { clueError } from '../lib/puzzle-numbers.js';
import {
	createCellValueModel,
	materializeBoard,
	outputFactories,
	renderCellGivens,
	withBoardTextOutput,
	type BoardFace,
	type BoardGraphTypes,
	type ContextExtended,
	type ParsedBoard,
	type Solver,
} from '../lib/index.js';

function circle(shade: Shade) {
	return {
		kind: 'circle',
		fill: shade === Shade.Black ? 'black' : 'white',
	} as const;
}

export class YinYangPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Yin-Yang',
		instructions:
			'Enter B for black circles, W for white circles and dots for unknowns. Each color must be edge-connected and cannot completely surround a vertex.',
		parser: YinYangPuzzle,
		grids: {
			square: {
				example: `B..W
WB..
....
....`,
			},
			hexagonal: {
				example: ` | B . B
< W . W`,
			},
			triangular: {
				example: `* - * - *
B . B . B
W . W . W`,
			},
		},
	});

	readonly givens = new Map<BoardFace, Shade>();

	constructor(readonly board: ParsedBoard) {
		for (const [face, [cell]] of board.cells) {
			switch (cell.value.toUpperCase()) {
				case '.':
					break;
				case 'B':
				case '●':
					this.givens.set(face, Shade.Black);
					break;
				case 'W':
				case '○':
					this.givens.set(face, Shade.White);
					break;
				default:
					throw clueError(board, face, 'Expected B, W or a dot.');
			}
		}
	}

	static fromGrid(document: GridDocument) {
		return new YinYangPuzzle(materializeBoard(document));
	}

	static fromText(text: string) {
		return this.fromGrid(parseGrid(text, 'square', 1));
	}

	get cellGivens() {
		return {
			givens: new Map(
				Array.from(this.givens, ([face, shade]) => [
					face,
					[circle(shade)],
				])
			),
		};
	}

	preview() {
		return renderCellGivens(this.board, this.cellGivens);
	}

	build(context: ContextExtended<string>, solver: Solver<string>) {
		const { board, cellGivens } = this;
		const output =
			board.gridType === 'square'
				? outputFactories.faceOnlyGrid(board.graph)
				: undefined;
		const colors = [Shade.Black, Shade.White];
		const model = createCellValueModel(
			context,
			solver,
			{ board, cellGivens, output },
			{
				values: colors,
				fixedValues: this.givens,
				scene: { tile: circle },
			}
		);
		const graph = context.graphConstraints<BoardGraphTypes>(board.graph);
		for (const color of colors) {
			solver.add(
				graph.isConnected(model.variables, (value) => value.eq(color))
			);
		}
		// A full ring is a 2x2 block on squares. Skip boundaries and holes.
		for (const vertex of board.graph.vertices()) {
			if (vertex.isInterior()) {
				const ring = [...vertex.incidentFaces()];
				for (const color of colors) {
					solver.add(
						context.Or(
							...ring.map((face) =>
								model.variables.forceGet(face).eq(color)
							)
						)
					);
				}
			}
		}
		return withBoardTextOutput(board, model);
	}
}
