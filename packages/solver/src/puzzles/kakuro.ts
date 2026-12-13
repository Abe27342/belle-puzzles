import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	constant,
	createFaceSceneRenderer,
	createValueModel,
	givenAt,
	outputFactories,
	parseNumber,
	parseTextGrids,
	tileGlyph,
	type ContextExtended,
	type FaceGridSizeProps,
	type FaceValueSolution,
	type GridFace,
	type Point,
	type SceneMark,
	type Solver,
} from '../lib/index.js';

export class KakuroPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<number>
> {
	static readonly example = String.raw` #  [23][30] #      #     [27][12][16]
[16] .   .   #     [17\24] .   .   .
[17] .   .  [15\29] .      .   .   .
[35] .   .   .      .      .  [12] #
 #   7   .   .     [7\8]   .   .   7
 #  [11][10\16] .   .      .   .   .
[21] .   .   .      .      5   .   .
 6   .   .   .      #      3   .   .`;

	static {
		registerPuzzle({
			name: 'Kakuro',
			instructions: String.raw`Enter sum clues (e.g. 7 or [16]) in normal grid format as they are appear in the puzzle. When a square clues both downward and to the right, use [down\across], e.g. [16\7].`,
			parser: KakuroPuzzle,
		});
	}

	readonly runs: { sum: number; faces: GridFace[] }[] = [];
	private readonly playable: GridFace[];
	private readonly clues: SceneMark[] = [];

	private constructor(size: FaceGridSizeProps, blocks: Map<Point, string>) {
		super(size, outputFactories.faceOnlyGrid);
		const blocked = new Set(
			Array.from(blocks.keys(), (coord) => this.grid.getFace(coord))
		);
		const isOpen = (face: GridFace) =>
			face.isInBounds() && !blocked.has(face);
		this.playable = Array.from(this.grid.faces()).filter(isOpen);
		for (const [coord, token] of blocks) {
			const face = this.grid.getFace(coord);
			this.output.faces.set(face, constant('#'));
			if (token === '#') {
				this.clues.push(givenAt(face.center, { kind: 'shade' }));
				continue;
			}
			const canGoDown = isOpen(face.down);
			const canGoAcross = isOpen(face.right);
			const parts = token.split('\\');
			if (
				parts.length !== (canGoDown && canGoAcross ? 2 : 1) ||
				(!canGoAcross && !canGoDown)
			) {
				throw new Error(
					`Kakuro clue at ${coord} must match the open runs below and to the right`
				);
			}
			const sums = parts.map((part) => {
				const sum = parseNumber(part, coord);
				if (sum === 0) {
					throw new Error(
						`Expected a positive Kakuro sum at ${coord}`
					);
				}
				return sum;
			});
			const down = canGoDown ? sums[0] : undefined;
			const across = canGoAcross ? sums[sums.length - 1] : undefined;
			const tile = { kind: 'kakuro-clue', down, across } as const;
			this.clues.push(givenAt(face.center, tile));

			for (const [step, sum] of [
				['down', down],
				['right', across],
			] as const) {
				if (sum === undefined) {
					continue;
				}
				const faces: GridFace[] = [];
				for (let next = face[step]; isOpen(next); next = next[step]) {
					faces.push(next);
				}
				this.runs.push({ sum, faces });
			}
		}
	}

	static fromText(text: string) {
		const blocks = new Map<Point, string>();
		const { width, height } = parseTextGrids(
			text,
			([token], coord) => blocks.set(coord, token),
			{ gridCount: 1 }
		);
		return new KakuroPuzzle(
			{ faceWidth: width, faceHeight: height },
			blocks
		);
	}

	override build(context: ContextExtended<string>, solver: Solver<string>) {
		const model = createValueModel(context, solver, {
			keys: this.playable,
			values: [1, 2, 3, 4, 5, 6, 7, 8, 9],
			output: this.output,
			name: (face) => `f_${face}`,
			bind: (output, face, binding) => output.faces.set(face, binding),
		});
		model.renderScene = createFaceSceneRenderer(this.grid, {
			clues: this.clues,
		});

		for (const run of this.runs) {
			const faceVars = run.faces.map((face) =>
				model.variables.forceGet(face)
			);
			solver.add(context.Distinct(...faceVars));
			solver.add(context.SumArray(faceVars).eq(run.sum));
		}

		return model;
	}
}
