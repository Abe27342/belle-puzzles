import { registerPuzzle } from '../catalog.js';
import {
	Arith,
	CartesianGridPuzzle,
	connectedConstraints,
	constant,
	createFaceValueModel,
	Direction,
	numericTile,
	outputFactories,
	parseNumber,
	parseTextGrids,
	sightLine,
	type ContextExtended,
	type FaceGridSizeProps,
	type FaceValueSolution,
	type GridFace,
	type Point,
	type Solver,
} from '../lib/index.js';

export interface KuromasuPuzzleProps extends FaceGridSizeProps {
	givens: { coord: Point; value: number }[];
}

enum Shade {
	White = 0,
	Black = 1,
}

export class KuromasuPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<Shade>
> {
	static readonly example = `
..9.....8..
........7..
....[12].....[16]
9..........
.[10].........
..[12].8.[11].3..
.........3.
..........3
7.....2....
..7........
..2.....5..
`.trim();

	static {
		registerPuzzle({
			name: 'Kuromasu',
			instructions: 'Enter a rectangular grid of numbered clues.',
			parser: KuromasuPuzzle,
		});
	}

	readonly #givens = new Map<GridFace, number>();

	constructor(props: KuromasuPuzzleProps) {
		super(props, outputFactories.faceOnlyGrid);
		for (const { coord, value } of props.givens) {
			const face = this.grid.getFace(coord);
			if (!face.isInBounds()) {
				throw new Error(`Given at ${coord} is out of bounds`);
			}
			if (!Number.isSafeInteger(value) || value < 1) {
				throw new Error(
					`Expected a positive Kuromasu clue at ${coord}`
				);
			}
			this.#givens.set(face, value);
		}
	}

	static fromText(text: string) {
		const givens: KuromasuPuzzleProps['givens'] = [];
		const { width, height } = parseTextGrids(
			text,
			([value], coord) =>
				givens.push({ coord, value: parseNumber(value, coord) }),
			{ gridCount: 1 }
		);
		return new KuromasuPuzzle({
			faceWidth: width,
			faceHeight: height,
			givens,
		});
	}

	override build(context: ContextExtended<string>, solver: Solver<string>) {
		const model = createFaceValueModel(context, solver, this, {
			values: [Shade.White, Shade.Black],
			glyphs: { [Shade.White]: '.', [Shade.Black]: '#' },
			scene: {
				tile: (shade) => ({
					kind: shade === Shade.Black ? 'shade' : 'blank',
				}),
				givens: new Map(
					Array.from(this.#givens, ([face, value]) => [
						face,
						[numericTile(value)],
					])
				),
			},
		});

		const faceIndicators = model.variables;
		const { All, If, SumArray, Implies } = context;
		let knownWhiteFace: GridFace | undefined;
		for (const [face, value] of this.#givens) {
			const valuesToSum: Arith<string>[] = [];
			for (const direction of Direction.cardinals) {
				const sightLineVariables = [];
				for (const faceAlongSightLine of sightLine(face, direction)) {
					sightLineVariables.push(
						faceIndicators.forceGet(faceAlongSightLine)
					);
					valuesToSum.push(
						If(
							All(
								sightLineVariables.map((v) => v.eq(Shade.White))
							),
							1,
							0
						)
					);
				}
			}

			solver.add(SumArray(valuesToSum).eq(value + 3));
			// Should kind of be redundant with the above constraint, but it's mentioned in the rules.
			solver.add(faceIndicators.forceGet(face).eq(Shade.White));
			knownWhiteFace ??= face;
		}

		const faceOrZero = (face: GridFace) =>
			faceIndicators.get(face) ?? context.zero;
		for (const face of this.grid.faces()) {
			solver.add(
				Implies(
					faceIndicators.forceGet(face).eq(Shade.Black),
					All(
						[...face.neighbors()].map((neighbor) =>
							faceOrZero(neighbor).eq(Shade.White)
						)
					)
				)
			);
		}

		solver.add(
			...connectedConstraints(
				context,
				faceIndicators,
				knownWhiteFace ? [knownWhiteFace] : this.grid.faces(),
				(v) => v.eq(Shade.White)
			)
		);

		for (const [face, value] of this.#givens) {
			model.output.faces.set(face, constant(value));
		}

		// TODO: Constrain numbered faces and their sight lines, black-cell adjacency, and white-cell connectivity.
		return model;
	}
}
