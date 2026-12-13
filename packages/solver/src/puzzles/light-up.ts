import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	constant,
	createFaceSceneRenderer,
	createValueModel,
	Direction,
	givenAt,
	outputFactories,
	parseNumber,
	parseTextGrids,
	sightLine,
	type ContextExtended,
	type FaceGridSizeProps,
	type FaceValueSolution,
	type GridFace,
	type Point,
	type SceneMark,
	type Solver,
} from '../lib/index.js';

export class LightUpPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<0 | 1>
> {
	static readonly example = `
#..#.....#
.......#..
.3....0...
..2..#...1
...10#....
....1##...
#...2..2..
...#....#.
..1.......
0.....1..0
`.trim();

	static {
		registerPuzzle({
			name: 'Light Up',
			aliases: ['Akari'],
			instructions:
				'Use dots for open cells, # for unnumbered walls, and 0-4 for numbered walls.',
			parser: LightUpPuzzle,
		});
	}

	readonly walls = new Map<GridFace, number | null>();

	private constructor(
		size: FaceGridSizeProps,
		walls: Map<Point, number | null>
	) {
		super(size, outputFactories.faceOnlyGrid);
		for (const [coord, count] of walls) {
			const face = this.grid.getFace(coord);
			this.walls.set(face, count);
			this.output.faces.set(face, constant(count ?? '#'));
		}
	}

	static fromText(text: string) {
		const walls = new Map<Point, number | null>();
		const { width, height } = parseTextGrids(
			text,
			([token], coord) => {
				const count = token === '#' ? null : parseNumber(token, coord);
				if (count !== null && count > 4) {
					throw new Error(`Light Up wall at ${coord} must be 0-4`);
				}
				walls.set(coord, count);
			},
			{ gridCount: 1 }
		);
		return new LightUpPuzzle(
			{ faceWidth: width, faceHeight: height },
			walls
		);
	}

	override build(context: ContextExtended<string>, solver: Solver<string>) {
		const model = createValueModel(context, solver, {
			keys: Array.from(this.grid.faces()),
			values: [0, 1],
			output: this.output,
			name: (face) => `bulb_${face}`,
			bind: (output, face, binding) => {
				if (!this.walls.has(face)) {
					output.faces.set(face, binding);
				}
			},
			glyphs: () => ({ 0: '.', 1: 'o' }),
		});
		const clues: SceneMark[] = [];
		for (const [face, count] of this.walls) {
			clues.push(givenAt(face.center, { kind: 'shade' }));
			if (count !== null) {
				clues.push(
					givenAt(face.center, { kind: 'number', value: count })
				);
			}
		}
		model.renderScene = createFaceSceneRenderer(this.grid, {
			clues,
			tile: (bulb) =>
				bulb ? { kind: 'circle', fill: 'white' } : { kind: 'blank' },
		});

		const { SumArray, Implies } = context;

		for (const [face, count] of this.walls.entries()) {
			solver.add(model.variables.forceGet(face).eq(0));

			if (count !== null) {
				solver.add(
					SumArray(
						[...face.neighbors()].map((n) =>
							model.variables.forceGet(n)
						)
					).eq(count)
				);
			}
		}

		for (const face of this.grid.faces()) {
			if (this.walls.has(face)) {
				continue;
			}

			const illuminationSources = new Set<GridFace>();
			for (const direction of Direction.cardinals) {
				for (const neighbor of sightLine(face, direction)) {
					if (this.walls.has(neighbor)) {
						break;
					}

					illuminationSources.add(neighbor);
				}
			}

			const lightSourcesVisible = SumArray(
				Array.from(illuminationSources).map((f) =>
					model.variables.forceGet(f)
				)
			);
			// All squares are illuminated
			solver.add(lightSourcesVisible.gt(0));
			// Light sources cannot see other light sources
			solver.add(
				Implies(
					model.variables.forceGet(face).eq(1),
					lightSourcesVisible.eq(1)
				)
			);
		}
		return model;
	}
}
