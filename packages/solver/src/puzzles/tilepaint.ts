import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	constant,
	createValueSceneRenderer,
	createPolyominoRooms,
	createValueModel,
	parseFaceClues,
	type ContextExtended,
	type FaceValueSolution,
	type ParsedFaceClues,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';
import { createSumRuns, type SumRunBoard } from '../lib/sum-runs.js';

enum Shade {
	White,
	Black,
}

export class TilepaintPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<Shade>
> {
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

	private constructor({ givens, ...size }: ParsedFaceClues<string>) {
		super(size);
		const labels = new Map<string, string>();
		const clues: ParsedFaceClues<string>['givens'] = [];
		for (const given of givens) {
			const { coord, value } = given;
			if (/^[a-z]$/i.test(value)) {
				labels.set(JSON.stringify(coord), value);
			} else {
				labels.set(JSON.stringify(coord), '#');
				clues.push(given);
				this.output.faces.set(
					this.grid.getFace(coord),
					constant(value === '#' ? ' ' : value)
				);
			}
		}
		this.#tiles = createPolyominoRooms(this.grid, labels, this.output);
		this.#board = createSumRuns(this.grid, clues, 'Tilepaint');
	}

	static fromText(text: string) {
		return new TilepaintPuzzle(parseFaceClues(text, ([token]) => token));
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const { playable, clues, runs } = this.#board;
		const model = createValueModel(context, solver, {
			keys: playable,
			values: [Shade.White, Shade.Black],
			output: this.output,
			name: (face) => `f_${face}`,
			bind: (output, face, binding) => output.faces.set(face, binding),
			glyphs: () => ({ [Shade.White]: '.', [Shade.Black]: '#' }),
		});
		model.renderScene = createValueSceneRenderer(this.grid, {
			rooms: this.#tiles,
			clues,
			tile: (shade) => ({
				kind: shade === Shade.Black ? 'shade' : 'blank',
			}),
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
