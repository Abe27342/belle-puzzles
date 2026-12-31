import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	createFaceValueModel,
	Direction,
	outputFactories,
	parseFaceClues,
	parseNumberedArrow,
	sightLine,
	type ContextExtended,
	type FaceValueSolution,
	type GridFace,
	type ParsedFaceClues,
	type Solver,
} from '../lib/index.js';

type YajisanKazusanClue = ReturnType<typeof parseNumberedArrow>;
export type YajisanKazusanPuzzleProps = ParsedFaceClues<YajisanKazusanClue>;

enum Shade {
	White,
	Black,
}

export class YajisanKazusanPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<Shade>
> {
	static readonly example = `
22..1
..1.0
.1.2.
1.0..
3..12

>>..v
..v.^
.>.<.
^.^..
>..<<
`.trim();

	static {
		registerPuzzle({
			name: 'Yajisan-Kazusan',
			instructions:
				'Enter two equally sized grids separated by a blank line: numbers first, then directions at the same positions. Use arrows (^v<>) or NEWS/UDLR for directions, and dots for empty cells. Enclose multi-digit numbers in brackets.',
			parser: YajisanKazusanPuzzle,
		});
	}

	readonly #clues = new Map<GridFace, YajisanKazusanClue>();

	constructor(props: YajisanKazusanPuzzleProps) {
		super(props, outputFactories.faceOnlyGrid);
		for (const { coord, value } of props.givens) {
			const face = this.grid.getFace(coord);
			if (!face.isInBounds()) {
				throw new Error(
					`Yajisan-Kazusan clue at ${coord} is out of bounds`
				);
			}
			this.#clues.set(face, value);
		}
	}

	public static fromText(text: string) {
		return new YajisanKazusanPuzzle(
			parseFaceClues(
				text,
				(values, coord) =>
					parseNumberedArrow(values, coord, 'Yajisan-Kazusan'),
				{ gridCount: 2 }
			)
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const { Exactly, Implies, Or } = context;
		const model = createFaceValueModel(context, solver, this, {
			values: [Shade.White, Shade.Black],
			glyphs: { [Shade.White]: '.', [Shade.Black]: '#' },
			scene: {
				tile: (shade) => ({
					kind: shade === Shade.Black ? 'shade' : 'blank',
				}),
				clues: new Map(
					Array.from(this.#clues, ([face, { heading, value }]) => [
						face,
						[
							{
								kind: 'arrow',
								direction: heading,
								value,
							},
						],
					])
				),
			},
		});

		const isWhite = (face: GridFace) =>
			model.variables.forceGet(face).eq(Shade.White);
		for (const face of this.grid.faces()) {
			for (const neighbor of [face.right, face.down]) {
				if (neighbor.isInBounds()) {
					solver.add(Or(isWhite(face), isWhite(neighbor)));
				}
			}
		}

		for (const [face, { heading, value }] of this.#clues) {
			const direction = Direction[heading];
			const ray = sightLine(face.translate(direction), direction);
			solver.add(
				Implies(
					isWhite(face),
					Exactly(
						Array.from(ray, (cell) =>
							model.variables.forceGet(cell).eq(Shade.Black)
						),
						value
					)
				)
			);
		}

		const corner = this.grid.getFace([0, 0]);
		const adjacent = corner.down.isInBounds() ? corner.down : corner.right;
		solver.add(
			context
				.graphConstraints(this.grid)
				.isConnected(
					model.variables,
					(v) => v.eq(Shade.White),
					adjacent.isInBounds() ? [corner, adjacent] : undefined
				)
		);
		return model;
	}
}
