import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	constant,
	createFaceSceneRenderer,
	createValueModel,
	outputFactories,
	parseFaceClues,
	type ContextExtended,
	type ParsedFaceClues,
	type FaceValueSolution,
	type GridFace,
	type SceneMark,
	type Solver,
} from '../lib/index.js';
import { createSumRuns, type SumRunBoard } from '../lib/sum-runs.js';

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

	readonly runs: SumRunBoard['runs'];
	private readonly playable: GridFace[];
	private readonly clues: SceneMark[];

	private constructor({ givens, ...size }: ParsedFaceClues<string>) {
		super(size, outputFactories.faceOnlyGrid);
		const { blocked, playable, clues, runs } = createSumRuns(
			this.grid,
			givens,
			'Kakuro'
		);
		this.playable = playable;
		this.clues = clues;
		this.runs = runs;
		for (const face of blocked) {
			this.output.faces.set(face, constant('#'));
		}
	}

	static fromText(text: string) {
		return new KakuroPuzzle(parseFaceClues(text, ([token]) => token));
	}

	override buildGraph(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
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
