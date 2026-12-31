import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	constant,
	createFaceSceneRenderer,
	createValueModel,
	Direction,
	givenAt,
	outputFactories,
	parseFaceClues,
	parseNumber,
	sightLine,
	tileGlyph,
	type Bool,
	type ContextExtended,
	type FaceTile,
	type FaceValueSolution,
	type GridFace,
	type ParsedFaceClues,
	type SceneMark,
	type Solver,
} from '../lib/index.js';

type Clue =
	| { black: true; count: number | null }
	| { black: false; length: number };

enum Bar {
	Horizontal,
	Vertical,
}

function barTile(bar: Bar): FaceTile {
	return { kind: 'bar', vertical: bar === Bar.Vertical };
}

export class TateboYokoboPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<Bar>
> {
	static readonly example = `
..3..
.[#0].[#0]2
..5..
2[#1].[#2].
..3..
`.trim();

	static {
		registerPuzzle({
			name: 'Tatebo-Yokobo',
			instructions:
				'Use dots for empty cells, numbers for line lengths, and # for black cells. Write numbered black cells as [#2] and multi-digit lengths as [12].',
			parser: TateboYokoboPuzzle,
		});
	}

	readonly #walls = new Map<GridFace, number | null>();
	readonly #lengths = new Map<GridFace, number>();

	private constructor({ givens, ...size }: ParsedFaceClues<Clue>) {
		super(size, outputFactories.faceOnlyGrid);
		for (const { coord, value } of givens) {
			const face = this.grid.getFace(coord);
			if (value.black) {
				this.#walls.set(face, value.count);
				this.output.faces.set(face, constant(value.count ?? '#'));
			} else {
				this.#lengths.set(face, value.length);
			}
		}
	}

	static fromText(text: string) {
		return new TateboYokoboPuzzle(
			parseFaceClues<Clue>(text, ([token], coord) => {
				if (token.startsWith('#')) {
					const count =
						token === '#'
							? null
							: parseNumber(token.slice(1), coord);
					if (count !== null && count > 4) {
						throw new Error(
							`Black cell at ${coord} must have a count of 0-4`
						);
					}
					return { black: true, count };
				}
				const length = parseNumber(token, coord);
				if (length === 0) {
					throw new Error(`Line length at ${coord} must be positive`);
				}
				return { black: false, length };
			})
		);
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createValueModel(context, solver, {
			keys: Array.from(this.grid.faces()).filter(
				(face) => !this.#walls.has(face)
			),
			values: [Bar.Horizontal, Bar.Vertical],
			output: this.output,
			name: (face) => `bar_${face}`,
			bind: (output, face, binding) => output.faces.set(face, binding),
			glyphs: () => ({
				[Bar.Horizontal]: tileGlyph(barTile(Bar.Horizontal)),
				[Bar.Vertical]: tileGlyph(barTile(Bar.Vertical)),
			}),
		});
		const clues: SceneMark[] = [];
		const { Exactly, Not } = context;
		const directions = [
			[Direction.N, Bar.Vertical],
			[Direction.S, Bar.Vertical],
			[Direction.W, Bar.Horizontal],
			[Direction.E, Bar.Horizontal],
		] as const;

		// Enforce wall constraints for black cells
		for (const [face, count] of this.#walls) {
			clues.push(givenAt(face.center, { kind: 'shade' }));
			if (count === null) {
				continue;
			}
			clues.push(givenAt(face.center, { kind: 'number', value: count }));
			const touching: Bool<string>[] = [];
			for (const [direction, bar] of directions) {
				const neighbor = model.variables.get(face.translate(direction));
				if (neighbor) {
					touching.push(neighbor.eq(bar));
				}
			}
			solver.add(Exactly(touching, count));
		}

		// Enforce length constraints for white cells
		for (const [face, length] of this.#lengths) {
			clues.push(givenAt(face.center, { kind: 'number', value: length }));
			// Contains "extension" expressions, one for each face on the rays
			// extending from the clue cell.
			// An entry for a given face is true if the line going through the
			// clue cells extends through that face. For example, with a horizontal 4:
			//
			//   bars:       | - 4 - - | -
			//   extensions: F T   T T F F
			//
			// The extensions array will collect these expressions for all directions.
			const extensions: Bool<string>[] = [];
			for (const [direction, bar] of directions) {
				let connected = model.variables.forceGet(face).eq(bar);
				for (const cell of sightLine(
					face.translate(direction),
					direction
				)) {
					if (this.#walls.has(cell)) {
						break;
					}
					connected = connected.and(
						model.variables.forceGet(cell).eq(bar)
					);
					if (this.#lengths.has(cell)) {
						// Length clues cannot share a line.
						solver.add(Not(connected));
						break;
					}
					extensions.push(connected);
				}
			}
			// The face itself is omitted from the extensions array.
			solver.add(Exactly(extensions, length - 1));
		}

		model.renderScene = createFaceSceneRenderer(this.grid, {
			clues,
			tile: barTile,
		});
		return model;
	}
}
