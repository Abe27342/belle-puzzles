import { registerPuzzle } from '../catalog.js';
import { createVertexPathSceneRenderer } from '../lib/scene/path-scene.js';
import {
	givenAt,
	PreviewPuzzle,
	constant,
	createEdgeIndicatorModel,
	parseNumber,
	parseFaceClues,
	sightLineSumConstraints,
	type ParsedFaceClues,
	type EdgeIndicatorModel,
	type EdgeIndicatorSolution,
	type CartesianScene,
	type Solver,
	ContextExtended,
} from '../lib/index.js';

export type CavePuzzleProps = ParsedFaceClues<number>;

export class CavePuzzle extends PreviewPuzzle<EdgeIndicatorSolution> {
	// https://en.wikipedia.org/wiki/Bag_(puzzle)
	static readonly example = `
...3
.4..
5.6.
...2
`.trim();
	static readonly instructions =
		'Enter a rectangular grid of numeric cell clues.';

	static {
		registerPuzzle({
			name: 'Cave',
			instructions: this.instructions,
			parser: CavePuzzle,
		});
	}

	readonly #givens: CavePuzzleProps['givens'];

	constructor({ board, givens }: CavePuzzleProps) {
		super(board);
		this.#givens = givens;
		for (const [face, count] of givens) {
			this.output.faces.set(face, constant(count));
		}
	}

	public static fromText(text: string) {
		return new this(
			parseFaceClues(text, ([char], coord) => parseNumber(char, coord))
		);
	}

	preview(): CartesianScene {
		const { faceWidth, faceHeight } = this.grid;
		const marks = Array.from(this.#givens, ([face, count]) =>
			givenAt(face.center, { kind: 'number', value: count })
		);
		return { type: 'square', faceWidth, faceHeight, marks };
	}

	protected createSceneRenderer(
		model: EdgeIndicatorModel
	): (solution: EdgeIndicatorSolution) => CartesianScene {
		return (solution) => {
			const scene = this.preview();
			for (const [face, inside] of model.classifyLoopFaces(solution)) {
				if (inside) {
					continue;
				}
				const [x, y] = face.center;
				scene.marks.push({ kind: 'shade', x, y, layer: 'answer' });
			}
			return scene;
		};
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): EdgeIndicatorModel {
		const model = createEdgeIndicatorModel(context, solver, this);
		model.renderScene = this.createSceneRenderer(model);
		const edgeVariables = model.variables;

		for (const [face, count] of this.#givens) {
			solver.add(
				...sightLineSumConstraints(context, face, count, (edge) =>
					(edgeVariables.get(edge) ?? context.zero).eq(0)
				)
			);
		}

		// Givens with < 5 must have at least one adjacent edge.
		const given = [...this.#givens].find(([, count]) => count < 5)?.[0];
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

export class BagPuzzle extends CavePuzzle {
	static {
		registerPuzzle({
			name: 'Bag',
			aliases: ['Corral'],
			instructions: this.instructions,
			parser: BagPuzzle,
		});
	}

	protected override createSceneRenderer() {
		return createVertexPathSceneRenderer(this.grid, this.preview().marks);
	}
}
