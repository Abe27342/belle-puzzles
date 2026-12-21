import { registerPuzzle } from '../catalog.js';
import {
	givenAt,
	CartesianGridPuzzle,
	createForceGetMap,
	createValueModel,
	createFaceSceneRenderer,
	Direction,
	outputFactories,
	parseNumber,
	parseTextGrids,
	sightLine,
	Vector,
	type ContextExtended,
	type FaceGridSizeProps,
	type FaceValueSolution,
	type GridFace,
	type Point,
	type Solver,
} from '../lib/index.js';

export interface HitoriPuzzleProps extends FaceGridSizeProps {
	cells: { coord: Point; value: number }[];
}

enum Shade {
	White,
	Black,
}

export class HitoriPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<Shade>
> {
	// https://en.wikipedia.org/wiki/Hitori
	static readonly example = `
48163257
36721654
23482861
41657735
72318512
35673184
64235478
87142356
`.trim();

	static {
		registerPuzzle({
			name: 'Hitori',
			instructions:
				'Enter a single grid with a number in every cell. Enclose multi-digit numbers in brackets.',
			parser: HitoriPuzzle,
		});
	}

	readonly #numbers = createForceGetMap<GridFace, number>();

	constructor(props: HitoriPuzzleProps) {
		super(props, outputFactories.faceOnlyGrid);
		for (const { coord, value } of props.cells) {
			const face = this.grid.getFace(coord);
			if (!face.isInBounds()) {
				throw new Error(`Cell at ${coord} is out of bounds`);
			}
			this.#numbers.set(face, value);
		}
		for (const face of this.grid.faces()) {
			if (!this.#numbers.has(face)) {
				throw new Error(
					`Expected a number at ${face.coord('singleGrid')}`
				);
			}
		}
	}

	public static fromText(text: string) {
		const cells: HitoriPuzzleProps['cells'] = [];
		const { width, height } = parseTextGrids(
			text,
			([value], coord) =>
				cells.push({ coord, value: parseNumber(value, coord) }),
			{ gridCount: 1 }
		);
		return new HitoriPuzzle({
			faceWidth: width,
			faceHeight: height,
			cells,
		});
	}

	public override build(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createValueModel(context, solver, {
			keys: this.grid.faces(),
			values: [Shade.White, Shade.Black],
			output: this.output,
			name: (face) => `f_${face}`,
			bind: (output, face, binding) => output.faces.set(face, binding),
			glyphs: (face) => ({
				[Shade.White]: String(this.#numbers.forceGet(face)),
				[Shade.Black]: '#',
			}),
		});

		model.renderScene = createFaceSceneRenderer<Shade>(this.grid, {
			tile: (shade) => ({
				kind: shade === Shade.Black ? 'shade' : 'blank',
			}),
			clues: Array.from(this.#numbers, ([face, value]) =>
				givenAt(face.center, { kind: 'number', value })
			),
		});

		for (const face of this.grid.faces()) {
			const sameNumberFaces = Direction.cardinals
				.flatMap((direction) => Array.from(sightLine(face, direction)))
				.filter(
					(f) =>
						f !== face &&
						this.#numbers.forceGet(f) ===
							this.#numbers.forceGet(face)
				);

			solver.add(
				context.Implies(
					model.variables.forceGet(face).eq(Shade.White),
					context.All(
						sameNumberFaces.map((f) =>
							model.variables.forceGet(f).eq(Shade.Black)
						)
					)
				)
			);

			solver.add(
				context.Implies(
					model.variables.forceGet(face).eq(Shade.Black),
					context.All(
						Array.from(face.neighbors(), (f) =>
							model.variables.forceGet(f).eq(Shade.White)
						)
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
