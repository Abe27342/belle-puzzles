import { registerPuzzle } from '../catalog.js';
import {
	CellValuePuzzle,
	constant,
	createCellValueModel,
	bindRoomBorders,
	partitionRooms,
	parseFaceClues,
	type ContextExtended,
	type GridFace,
	type ParsedFaceClues,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';
import { createSumRuns, type SumRunBoard } from '../lib/sum-runs.js';

enum Shade {
	White,
	Black,
}

export class TilepaintPuzzle extends CellValuePuzzle<Shade> {
	// https://www.nikoli.co.jp/en/puzzles/tilepaint/
	static readonly example = `
#1412
1ABCD
2EBFF
3GHHI
2JKLI
`.trim();

	static {
		registerPuzzle({
			name: 'Tilepaint',
			instructions: String.raw`Use letters for tiles. Orthogonally connected cells with the same letter form one tile. Enter counts above or to the left of each run, [down\across] for paired clues, [12] for multi-digit counts, and # for unused cells.`,
			parser: TilepaintPuzzle,
		});
	}

	readonly #tiles: PolyominoRooms;
	readonly #board: SumRunBoard;

	private constructor({ board, givens }: ParsedFaceClues<string>) {
		super(board);
		const clues = new Map<GridFace, string>();
		for (const [face, value] of givens) {
			if (!/^[a-z]$/i.test(value)) {
				clues.set(face, value);
				this.output.faces.set(
					face,
					constant(value === '#' ? ' ' : value)
				);
			}
		}
		this.#tiles = partitionRooms(board, (face) =>
			clues.has(face) ? '#' : givens.get(face) ?? '.'
		);
		bindRoomBorders(this.grid, this.#tiles, this.output);
		this.#board = createSumRuns(this.grid, clues, 'Tilepaint');
	}

	static fromText(text: string) {
		return new TilepaintPuzzle(parseFaceClues(text, ([token]) => token));
	}

	get cellGivens() {
		return { rooms: this.#tiles, clues: this.#board.clues };
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const { playable, runs } = this.#board;
		const model = createCellValueModel(context, solver, this, {
			faces: playable,
			values: [Shade.White, Shade.Black],
			glyphs: { [Shade.White]: '.', [Shade.Black]: '#' },
			scene: {
				tile: (shade) => ({
					kind: shade === Shade.Black ? 'shade' : 'blank',
				}),
			},
		});

		for (const tile of this.#tiles.rooms) {
			const [first, ...rest] = tile;
			if (this.#board.blocked.has(first)) {
				continue;
			}
			const shade = model.variables.forceGet(first);
			for (const face of rest) {
				solver.add(model.variables.forceGet(face).eq(shade));
			}
		}
		for (const { faces, sum } of runs) {
			solver.add(
				context.Exactly(
					faces.map((face) =>
						model.variables.forceGet(face).eq(Shade.Black)
					),
					sum
				)
			);
		}
		return model;
	}
}
