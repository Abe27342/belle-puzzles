import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument } from '../lib/grid/ast.js';
import {
	blackCellsConnected,
	noBlackSquares,
	withShadingOutput,
} from '../lib/grid/connected-shading.js';
import { parseGrid } from '../lib/grid/parser.js';
import { createShadingModel, Shade } from '../lib/grid/shading.js';
import { clueError } from '../lib/puzzle-numbers.js';
import {
	materializeBoard,
	renderCellGivens,
	type ContextExtended,
	type GridFace,
	type ParsedBoard,
	type Solver,
} from '../lib/index.js';

// Cut each ring at a white cell so a run crossing the starting point stays intact.
const rings = Array.from({ length: 256 }, (_, mask) => {
	const bits = mask.toString(2).padStart(8, '0');
	const cut = bits.indexOf('0');
	const runs =
		(bits.slice(cut) + bits.slice(0, cut))
			.split('0')
			.filter(Boolean)
			.map((run) => run.length)
			.sort()
			.join('') || '0';
	return { bits, runs };
});

export class TapaPuzzle {
	static readonly registration = registerGridPuzzle({
		name: 'Tapa',
		instructions:
			'Enter clockwise-ring shaded run lengths in any order, e.g. [21] or [1,1]. Use 0 for no shaded neighbors and dots for empty cells.',
		parser: TapaPuzzle,
		grids: {
			square: {
				example: `....
.6[51].
..[12].
22[11]1`,
			},
		},
	});

	readonly clues = new Map<GridFace, string>();
	constructor(readonly board: ParsedBoard<'square'>) {
		for (const [face, [{ value }]] of board.cells) {
			if (value === '.') {
				continue;
			}
			if (!/^(?:0|[1-8](?:,?[1-8]){0,3})$/.test(value)) {
				throw clueError(board, face, 'Expected Tapa run lengths or 0.');
			}
			this.clues.set(face, value.replaceAll(',', ''));
		}
	}

	static fromGrid(document: GridDocument<'square'>) {
		return new TapaPuzzle(materializeBoard(document));
	}
	static fromText(text: string) {
		return this.fromGrid(parseGrid(text, 'square', 1));
	}
	get cellGivens() {
		return {
			givens: new Map(
				Array.from(this.clues, ([face, value]) => [
					face,
					value.length === 1
						? Number(value)
						: [
								{
									kind: 'label' as const,
									value: [...value].join(','),
								},
						  ],
				])
			),
		};
	}
	preview() {
		return renderCellGivens(this.board, this.cellGivens);
	}
	build(context: ContextExtended<string>, solver: Solver<string>) {
		const model = createShadingModel(
			context,
			solver,
			this,
			(face) => this.clues.get(face as GridFace) ?? '.'
		);
		solver.add(
			blackCellsConnected(context, this.board, model),
			noBlackSquares(context, this.board, model)
		);
		for (const [face, clue] of this.clues) {
			solver.add(model.variables.forceGet(face).eq(Shade.White));
			const neighbors = [
				face.up.left,
				face.up,
				face.up.right,
				face.right,
				face.down.right,
				face.down,
				face.down.left,
				face.left,
			];
			// Missing neighbors are white separators, not gaps to close up.
			const black = neighbors.map((cell) =>
				cell.isInBounds()
					? model.variables.forceGet(cell).eq(Shade.Black)
					: context.off
			);
			const key = [...clue].sort().join('');
			solver.add(
				context.Some(
					rings
						.filter(({ runs }) => runs === key)
						.map(({ bits }) =>
							context.All(
								black.map((b, i) =>
									bits[i] === '1' ? b : b.not()
								)
							)
						)
				)
			);
		}
		return withShadingOutput(this.board, model);
	}
}
