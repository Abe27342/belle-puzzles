import { registerPuzzle } from '../catalog.js';
import {
	CellValuePuzzle,
	createBinaryCellModel,
	outputFactories,
	parseFaceClues,
	parsePearlColor,
	squareTetrominoes,
	type CellGivens,
	type ContextExtended,
	type ParsedFaceClues,
	type Solver,
} from '../lib/index.js';
import { addPiecePlacementConstraints } from '../lib/grid/piece-placement.js';
import { readInventory, type InventoryItem } from '../lib/parsing/inventory.js';

export class StatueParkPuzzle extends CellValuePuzzle<0 | 1> {
	static readonly example = `
Pieces: L O I
B..W.B
....B.
BB....
..W...
......
.B..B.
`.trim();

	static {
		registerPuzzle({
			name: 'Statue Park',
			instructions:
				'B for black circles, W for white, . for empty. Optional first line Pieces: I L O S T. Repeat shapes for copies; use slash-separated bitmaps such as ##/#. for custom pieces.',
			parser: StatueParkPuzzle,
		});
	}
	readonly cellGivens: CellGivens;
	private constructor(
		private readonly clues: ParsedFaceClues<'white' | 'black'>,
		tokens: InventoryItem[]
	) {
		super(clues.board, outputFactories.faceOnlyGrid);
		this.cellGivens = {
			clues: new Map(
				Array.from(clues.givens, ([face, fill]) => [
					face,
					[{ kind: 'circle', fill }],
				])
			),
		};
		const shapes = new Map(Object.entries(squareTetrominoes(this.grid)));
		this.pieces = tokens.map(({ text: token, error }) => {
			const named = shapes.get(token);
			if (named) {
				return named;
			}
			const rows = token.split('/');
			if (
				rows.some(
					(row) =>
						row.length !== rows[0].length || !/^[.#]+$/.test(row)
				)
			) {
				throw error(`Invalid piece: ${token}`);
			}
			const cells = rows.flatMap((row, y) =>
				Array.from(row, (c, x) =>
					c === '#' ? ([x, y] as const) : undefined
				).filter((c) => c !== undefined)
			);
			const shape = this.grid.polyominoAt(cells);
			const seen = new Set(shape.faces.slice(0, 1));
			for (const face of seen) {
				for (const next of [
					face.left,
					face.right,
					face.up,
					face.down,
				]) {
					if (shape.has(next)) {
						seen.add(next);
					}
				}
			}
			if (!seen.size || seen.size !== shape.size) {
				throw error(`Expected a connected piece: ${token}`);
			}
			return shape;
		});
	}
	private readonly pieces;

	static fromText(text: string) {
		const { grid, pieces } = readInventory(text, 'pieces', [
			'I',
			'L',
			'O',
			'S',
			'T',
		]);
		return new StatueParkPuzzle(
			parseFaceClues(grid, ([value], coord) =>
				parsePearlColor(value, coord)
			),
			pieces
		);
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createBinaryCellModel(context, solver, this, {
			glyphs: ['.', '#'],
			scene: { tile: (value) => ({ kind: value ? 'shade' : 'blank' }) },
		});
		addPiecePlacementConstraints(
			context,
			solver,
			this.grid,
			model,
			this.pieces,
			'edges'
		);
		for (const [face, fill] of this.clues.givens) {
			const occupied = model.isSelected(face);
			solver.add(fill === 'black' ? occupied : occupied.not());
		}
		solver.add(
			context
				.graphConstraints(this.grid)
				.isConnected(model.variables, (value) => value.eq(0))
		);
		return model;
	}
}
