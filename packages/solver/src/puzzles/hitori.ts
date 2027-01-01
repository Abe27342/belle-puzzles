import { registerPuzzle } from '../catalog.js';
import {
	CellValuePuzzle,
	createCellValueModel,
	type CellGivens,
	Direction,
	outputFactories,
	parseNumber,
	parseFaceClues,
	sightLine,
	type ContextExtended,
	type GridFace,
	type ParsedFaceClues,
	type Solver,
} from '../lib/index.js';

export type HitoriPuzzleProps = ParsedFaceClues<number>;

enum Shade {
	White,
	Black,
}

export class HitoriPuzzle extends CellValuePuzzle<Shade> {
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

	readonly #numbers: Map<GridFace, number>;

	constructor({ board, givens }: HitoriPuzzleProps) {
		super(board, outputFactories.faceOnlyGrid);
		this.#numbers = givens;
		for (const face of this.grid.faces()) {
			if (!this.#numbers.has(face)) {
				throw new Error(
					`Expected a number at ${face.coord('singleGrid')}`
				);
			}
		}
	}

	public static fromText(text: string) {
		return new HitoriPuzzle(
			parseFaceClues(text, ([value], coord) => parseNumber(value, coord))
		);
	}

	get cellGivens(): CellGivens {
		return {
			clues: new Map(
				Array.from(this.#numbers, ([face, value]) => [
					face,
					[{ kind: 'number', value }],
				])
			),
		};
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createCellValueModel(context, solver, this, {
			values: [Shade.White, Shade.Black],
			glyphs: (face) => ({
				[Shade.White]: String(this.#numbers.get(face)),
				[Shade.Black]: '#',
			}),
			scene: {
				tile: (shade) => ({
					kind: shade === Shade.Black ? 'shade' : 'blank',
				}),
			},
		});

		for (const face of this.grid.faces()) {
			const sameNumberFaces = Direction.cardinals
				.flatMap((direction) => Array.from(sightLine(face, direction)))
				.filter(
					(f) =>
						f !== face &&
						this.#numbers.get(f) === this.#numbers.get(face)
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
