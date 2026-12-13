import { registerPuzzle } from '../catalog.js';
import { createVertexPathSceneRenderer } from '../lib/scene/path-scene.js';
import {
	givenAt,
	CartesianGridPuzzle,
	constant,
	connectedLoopConstraints,
	createEdgeIndicatorModel,
	parseNumber,
	parseTextGrids,
	sightLineSumConstraints,
	Point,
	type FaceGridSizeProps,
	type EdgeIndicatorModel,
	type EdgeIndicatorSolution,
	type GridFace,
	type PuzzleScene,
	type Solver,
	type TextGridVisitor,
	ContextExtended,
} from '../lib/index.js';

export interface CavePuzzleProps extends FaceGridSizeProps {
	givens: ConstructionGivens[];
}

interface Given {
	face: GridFace;
	/**
	 * Number of visible faces in cardinal directions, including this face.
	 */
	count: number;
}

/**
 * @remarks
 * Used only prior to constructing a {@link CavePuzzle}.
 *
 * {@link Given} is more convenient to work with once the grid has been constructed.
 */
interface ConstructionGivens {
	coord: Point;
	/**
	 * Number of visible faces in cardinal directions, including this face.
	 */
	count: number;
}

export class CavePuzzle extends CartesianGridPuzzle<EdgeIndicatorSolution> {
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

	#givens: Given[];

	constructor(props: CavePuzzleProps) {
		super(props);

		this.#givens = props.givens.map((p) => ({
			face: this.grid.getFace(p.coord),
			count: p.count,
		}));
		for (const given of this.#givens) {
			if (!given.face.isInBounds()) {
				throw new Error(`Given at ${given.face} is out of bounds`);
			}
			this.output.faces.set(given.face, constant(given.count));
		}
	}

	public static fromText(text: string) {
		const givens: ConstructionGivens[] = [];
		const visitor: TextGridVisitor = ([char], coord) => {
			givens.push({ coord, count: parseNumber(char, coord) });
		};
		const { width, height } = parseTextGrids(text, visitor, {
			gridCount: 1,
		});
		return new this({
			faceWidth: width,
			faceHeight: height,
			givens,
		});
	}

	protected get clueMarks() {
		return this.#givens.map(({ face, count }) =>
			givenAt(face.center, { kind: 'number', value: count })
		);
	}

	protected createSceneRenderer(
		model: EdgeIndicatorModel
	): (solution: EdgeIndicatorSolution) => PuzzleScene {
		const givens = this.clueMarks;
		return (solution) => {
			const { faceWidth, faceHeight } = this.grid;
			const marks = [...givens];
			for (const [face, inside] of model.classifyLoopFaces(solution)) {
				if (inside) {
					continue;
				}
				const [x, y] = face.center;
				marks.push({ kind: 'shade', x, y, layer: 'answer' });
			}
			return { faceWidth, faceHeight, marks };
		};
	}

	public override build(
		context: ContextExtended<string>,
		solver: Solver<string>
	): EdgeIndicatorModel {
		const model = createEdgeIndicatorModel(context, solver, this);
		model.renderScene = this.createSceneRenderer(model);
		const edgeVariables = model.variables;

		for (const { count, face } of this.#givens) {
			solver.add(
				...sightLineSumConstraints(context, face, count, edgeVariables)
			);
		}

		// Givens with < 5 must have at least one adjacent edge.
		const given = this.#givens.find((g) => g.count < 5);
		solver.add(
			...connectedLoopConstraints(
				context,
				this.grid,
				edgeVariables,
				given?.face.incidentEdges() ?? this.grid.edges()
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
		return createVertexPathSceneRenderer(this.grid, this.clueMarks);
	}
}
