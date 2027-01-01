import { registerPuzzle } from '../catalog.js';
import { createRegionSceneRenderer } from '../lib/scene/region-scene.js';
import {
	givenAt,
	DiagramPuzzle,
	constant,
	ContextExtended,
	createEdgeIndicatorModel,
	EdgeIndicatorModel,
	EdgeIndicatorSolution,
	oob,
	outputFactories,
	parseFaceClues,
	rectangleConstraints,
	twoByTwoBlocks,
	type ParsedFaceClues,
	type Solver,
} from '../lib/index.js';

type TatamiChar = '-' | '|' | '+';

export type TatamibariPuzzleProps = ParsedFaceClues<TatamiChar>;

type TatamibariModel = EdgeIndicatorModel;

type TatamibariSolution = EdgeIndicatorSolution;

export class TatamibariPuzzle extends DiagramPuzzle<TatamibariSolution> {
	static readonly example = `
....-..
..-..|.
.|.....
....-..
.......
..+.|..
.....+.
`.trim();

	static {
		registerPuzzle({
			name: 'Tatamibari',
			instructions: 'Enter +, -, and | clues. Use ~ for a missing cell.',
			parser: TatamibariPuzzle,
		});
	}

	readonly #givens: TatamibariPuzzleProps['givens'];

	constructor({ board, givens }: TatamibariPuzzleProps) {
		super(board, outputFactories.vertexOnlyGrid);
		this.#givens = givens;
		const glyphs = {
			'-': 'H',
			'|': 'V',
			'+': '+',
		};
		for (const [face, value] of givens) {
			this.output.faces.set(face, constant(glyphs[value]));
		}
	}

	/**
	 * @param text Text representation of the Tatamibari puzzle grid.
	 */
	public static fromText(text: string) {
		return new TatamibariPuzzle(
			parseFaceClues(
				text,
				([char]) =>
					['-', '|', '+'].includes(char)
						? (char as TatamiChar)
						: oob(char),
				{ allowHoles: true }
			)
		);
	}

	get sceneRenderer() {
		return createRegionSceneRenderer(
			this.grid,
			Array.from(this.#givens, ([face, value]) =>
				givenAt(face.center, { kind: 'label', value })
			)
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): TatamibariModel {
		const grid = this.grid;
		const { Iff, AtLeast } = context;

		const model = createEdgeIndicatorModel(context, solver, this);
		const edgeIndicators = model.variables;
		const faceAssignments = context.ints(this.grid.faces(), {
			min: 0,
			max: this.#givens.size - 1,
		});

		const givenFaces = [...this.#givens.keys()];
		// For each given, variables for its rectangle's sizes and positions.
		const faceWidth = this.grid.faceWidth;
		const faceHeight = this.grid.faceHeight;
		const widths = context.ints(givenFaces, {
			min: 1,
			max: faceWidth,
		});
		const heights = context.ints(givenFaces, {
			min: 1,
			max: faceHeight,
		});
		const { minX, maxX, minY, maxY } = grid.bounds;
		const tops = context.ints(givenFaces, { min: minY, max: maxY });
		const lefts = context.ints(givenFaces, { min: minX, max: maxX });

		for (const edge of this.grid.edges()) {
			const edgeVar = edgeIndicators.forceGet(edge);
			if (edge.isOnBoundary()) {
				solver.add(edgeVar.eq(1));
			} else {
				const [a, b] = Array.from(edge.incidentFaces(), (f) =>
					faceAssignments.forceGet(f)
				);
				solver.add(Iff(edgeVar.eq(1), a.neq(b)));
			}
		}

		for (const [i, face] of givenFaces.entries()) {
			const value = this.#givens.get(face)!;
			solver.add(faceAssignments.forceGet(face).eq(i));

			const topVar = tops.forceGet(face);
			const leftVar = lefts.forceGet(face);
			const heightVar = heights.forceGet(face);
			const widthVar = widths.forceGet(face);

			if (value === '+') {
				solver.add(heightVar.eq(widthVar));
			} else if (value === '|') {
				solver.add(heightVar.gt(widthVar));
			} else {
				solver.add(heightVar.lt(widthVar));
			}

			solver.add(
				...rectangleConstraints(
					context,
					grid,
					faceAssignments,
					i,
					leftVar,
					topVar,
					widthVar,
					heightVar
				)
			);
		}

		// No four rectangles meet at the same corner.
		for (const block of twoByTwoBlocks(grid.faces())) {
			const [a, b, c, d] = block.map((face) =>
				faceAssignments.forceGet(face)
			);
			solver.add(
				AtLeast(
					[a.eq(b), a.eq(c), a.eq(d), b.eq(c), b.eq(d), c.eq(d)],
					1
				)
			);
		}

		return model;
	}
}
