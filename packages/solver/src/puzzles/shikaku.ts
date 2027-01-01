import { registerPuzzle } from '../catalog.js';
import { createRegionSceneRenderer } from '../lib/scene/region-scene.js';
import {
	givenAt,
	DiagramPuzzle,
	constant,
	ContextExtended,
	createBooleanEdgeModel,
	BooleanEdgeModel,
	EdgeIndicatorSolution,
	outputFactories,
	parseNumber,
	parseFaceClues,
	type ParsedFaceClues,
	type Solver,
} from '../lib/index.js';

export type ShikakuPuzzleProps = ParsedFaceClues<number>;

type ShikakuModel = BooleanEdgeModel;

type ShikakuSolution = EdgeIndicatorSolution;

export class ShikakuPuzzle extends DiagramPuzzle<ShikakuSolution> {
	// https://en.wikipedia.org/wiki/Shikaku
	static readonly example = `
.4.........
24..3......
.......[16]...
6524..4....
....25..2.7
..2..24.2..
....[16]......
...........
....[12].6....
2........9.
...........
`.trim();

	static {
		registerPuzzle({
			name: 'Shikaku',
			instructions: 'Enter a rectangular grid of numeric cell clues.',
			parser: ShikakuPuzzle,
		});
	}

	readonly #givens: ShikakuPuzzleProps['givens'];

	constructor({ board, givens }: ShikakuPuzzleProps) {
		super(board, outputFactories.vertexOnlyGrid);
		this.#givens = givens;
		for (const [face, value] of givens) {
			this.output.faces.set(face, constant(value));
		}
	}

	/**
	 * @param text Text representation of the Shikaku puzzle grid.
	 */
	public static fromText(text: string) {
		return new ShikakuPuzzle(
			parseFaceClues(text, ([value], coord) => parseNumber(value, coord))
		);
	}

	get sceneRenderer() {
		return createRegionSceneRenderer(
			this.grid,
			Array.from(this.#givens, ([face, value]) =>
				givenAt(face.center, { kind: 'number', value })
			)
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): ShikakuModel {
		const { And, Or, Bound, If, SumArray, Not, All, Iff, Sum } = context;

		const model = createBooleanEdgeModel(context, this);
		const edgeIndicators = model.variables;
		const faceAssignments = context.ints(this.grid.faces(), {
			min: 0,
			max: this.#givens.size - 1,
		});

		// For each given, a variable for its rectangle's size.
		const givenFaces = [...this.#givens.keys()];
		const widths = context.ints(givenFaces, {
			min: 1,
			max: this.grid.faceWidth,
		});
		const heights = context.ints(givenFaces, {
			min: 1,
			max: this.grid.faceHeight,
		});
		const tops = context.ints(givenFaces, {
			min: 0,
			max: this.grid.faceHeight - 1,
		});
		const lefts = context.ints(givenFaces, {
			min: 0,
			max: this.grid.faceWidth - 1,
		});

		for (const edge of this.grid.edges()) {
			const edgeVar = edgeIndicators.forceGet(edge);
			if (edge.isOnBoundary()) {
				solver.add(edgeVar);
			} else {
				const [a, b] = Array.from(edge.incidentFaces(), (f) =>
					faceAssignments.forceGet(f)
				);
				solver.add(Iff(edgeVar, a.neq(b)));
			}
		}

		for (const [i, face] of givenFaces.entries()) {
			const value = this.#givens.get(face)!;
			solver.add(faceAssignments.forceGet(face).eq(i));
			// Area matches
			solver.add(
				Or(
					...Array.from(rectangles(value), ([w, h]) =>
						And(
							widths.forceGet(face).eq(w),
							heights.forceGet(face).eq(h)
						)
					)
				)
			);

			const topVar = tops.forceGet(face);
			const leftVar = lefts.forceGet(face);
			const heightVar = heights.forceGet(face);
			const widthVar = widths.forceGet(face);

			// Whatever we assign to top/left/width/height for this rectangle, indicator variables for contained faces must reflect it.
			for (const containedFace of this.grid.faces()) {
				const [x, y] = containedFace.coord('singleGrid');
				solver.add(
					Iff(
						faceAssignments.forceGet(containedFace).eq(i),
						And(
							topVar.le(y),
							Sum(topVar, heightVar).gt(y),
							leftVar.le(x),
							Sum(leftVar, widthVar).gt(x)
						)
					)
				);
			}
		}

		return model;
	}
}

function* rectangles(n: number): Iterable<[number, number]> {
	for (let width = 1; width <= Math.floor(Math.sqrt(n)); width++) {
		if (n % width === 0) {
			const height = n / width;
			yield [width, height];
			yield [height, width];
		}
	}
}
