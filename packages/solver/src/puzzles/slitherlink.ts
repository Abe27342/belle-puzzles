import { registerPuzzle } from '../catalog.js';
import { createVertexPathSceneRenderer } from '../lib/scene/path-scene.js';
import {
	DiagramPuzzle,
	constant,
	createEdgeIndicatorModel,
	parseNumber,
	parseFaceClues,
	type ParsedFaceClues,
	type EdgeIndicatorModel,
	type EdgeIndicatorSolution,
	givenAt,
	type Solver,
	ContextExtended,
} from '../lib/index.js';

export type SlitherlinkPuzzleProps = ParsedFaceClues<number>;

export class SlitherlinkPuzzle extends DiagramPuzzle<EdgeIndicatorSolution> {
	// https://en.wikipedia.org/wiki/Slitherlink
	static readonly example = `
....0.
33..1.
..12..
..20..
.1..11
.2....
`.trim();

	static {
		registerPuzzle({
			name: 'Slitherlink',
			aliases: ['Fences', 'Takegaki'],
			instructions:
				'Enter single-digit cell clues (0-4). Use ~ for a missing cell.',
			parser: SlitherlinkPuzzle,
		});
	}

	readonly #givens: SlitherlinkPuzzleProps['givens'];

	constructor({ board, givens }: SlitherlinkPuzzleProps) {
		super(board);
		this.#givens = givens;
		for (const [face, count] of givens) {
			this.output.faces.set(face, constant(count));
		}
	}

	public static fromText(text: string) {
		const props = parseFaceClues(
			text,
			([char], coord) => {
				const digit = parseNumber(char, coord);
				if (digit > 4) {
					throw new Error(`Slitherlink clue at ${coord} must be 0-4`);
				}
				return digit;
			},
			{ allowHoles: true }
		);
		return new SlitherlinkPuzzle(props);
	}

	get sceneRenderer() {
		return createVertexPathSceneRenderer(
			this.grid,
			Array.from(this.#givens, ([face, count]) =>
				givenAt(face.center, { kind: 'number', value: count })
			)
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): EdgeIndicatorModel {
		const model = createEdgeIndicatorModel(context, solver, this);
		const edgeVariables = model.variables;

		for (const [face, count] of this.#givens) {
			const adjacentFaceVariables = Array.from(
				face.incidentEdges(),
				(e) => edgeVariables.forceGet(e)
			);
			solver.add(context.SumArray(adjacentFaceVariables).eq(count));
		}

		// Pick an arbitrary nonzero constraint to use for the minimalEnabledVariables.
		const given = [...this.#givens].find(([, count]) => count > 0)?.[0];
		solver.add(
			context
				.graphConstraints(this.grid)
				.isConnectedLoop(
					edgeVariables,
					given?.incidentEdges() ?? this.grid.edges()
				)
		);
		return model;
	}
}
