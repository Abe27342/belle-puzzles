import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	connectedLoopConstraints,
	constant,
	createEdgeIndicatorModel,
	createValueModel,
	Direction,
	givenAt,
	isEmptyGridCharacter,
	parseDirection,
	parseNumber,
	parseTextGrids,
	sightLine,
	type BuiltPuzzle,
	type CartesianGraphTypes,
	type ContextExtended,
	type EdgeIndicatorSolution,
	type GridVertex,
	type Point,
	type Solver,
	type VertexGridSizeProps,
	type VertexValueSolution,
} from '../lib/index.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';

interface YajilinClue {
	value: number;
	heading: ReturnType<typeof parseDirection>;
}

export interface YajilinPuzzleProps extends VertexGridSizeProps {
	clues: (YajilinClue & { coord: Point })[];
}

export interface YajilinSolution {
	edges: EdgeIndicatorSolution;
	shading: VertexValueSolution<0 | 1>;
}

export class YajilinPuzzle extends CartesianGridPuzzle<YajilinSolution> {
	static readonly example = `
.........
....1.1..
...2...2.
.........
.........
.........
.0...2...
..3.2....
.........

.........
....>.v..
...v...v.
.........
.........
.........
.>...^...
..^.<....
.........
`.trim();

	static {
		registerPuzzle({
			name: 'Yajilin',
			instructions:
				'Enter two equally sized grids separated by a blank line: numbers first, then directions at the same positions. Use arrows (^v<>) or NEWS/UDLR for directions, and dots for empty cells. Enclose multi-digit numbers in brackets.',
			parser: YajilinPuzzle,
		});
	}

	readonly clues = new Map<GridVertex, YajilinClue>();

	constructor(props: YajilinPuzzleProps) {
		super(props);
		for (const { coord, value, heading } of props.clues) {
			const vertex = this.grid.getVertex(coord);
			if (!vertex.isInBounds()) {
				throw new Error(`Yajilin clue at ${coord} is out of bounds`);
			}
			this.clues.set(vertex, { value, heading });
			this.output.vertices.set(vertex, constant(`${value}${heading}`));
		}
	}

	static fromText(text: string) {
		const clues: YajilinPuzzleProps['clues'] = [];
		const { width, height } = parseTextGrids(
			text,
			([number, direction], coord) => {
				if (
					isEmptyGridCharacter(number) ||
					isEmptyGridCharacter(direction)
				) {
					throw new Error(
						`Yajilin clue at ${coord} requires both a number and a direction`
					);
				}
				const heading = parseDirection(direction, coord);
				clues.push({
					coord,
					value: parseNumber(number, coord),
					heading,
				});
			},
			{ gridCount: 2 }
		);
		return new YajilinPuzzle({
			vertexWidth: width,
			vertexHeight: height,
			clues,
		});
	}

	override build(
		context: ContextExtended<string>,
		solver: Solver<string>
	): BuiltPuzzle<CartesianGraphTypes, YajilinSolution> {
		const edges = createEdgeIndicatorModel(context, solver, this);
		const shading = createValueModel(context, solver, {
			keys: Array.from(this.grid.vertices()),
			values: [0, 1] as const,
			output: edges.output,
			bind: (output, vertex, binding) => {
				if (!this.clues.has(vertex)) {
					output.vertices.set(vertex, binding);
				}
			},
			name: (vertex) => `shade_${vertex}`,
			glyphs: () => ({ 0: '.', 1: '#' }),
		});
		const renderPaths = createCellPathSceneRenderer(this.grid, []);

		const { Sum, Or, Exactly, Bool } = context;
		// Bind shaded vertices to edge model
		const graphConstraints = context.graphConstraints(this.grid);
		for (const v of this.grid.vertices()) {
			solver.add(
				context.Iff(
					graphConstraints.degree(v, edges.variables).eq(0),
					Or(
						shading.variables.forceGet(v).eq(1),
						this.clues.has(v) ? Bool.val(true) : Bool.val(false)
					)
				)
			);
		}

		for (const [v, clue] of this.clues) {
			solver.add(shading.variables.forceGet(v).eq(0));
			const direction = Direction[clue.heading];
			const shadedSquareCount = clue.value;
			solver.add(
				Exactly(
					Array.from(sightLine(v, direction), (v) =>
						shading.variables.forceGet(v).eq(1)
					),
					shadedSquareCount
				)
			);
		}

		// No two black squares adjacent.
		for (const e of this.grid.edges()) {
			const [v, w] = e.vertices.map((v) => shading.variables.forceGet(v));
			solver.add(Or(v.eq(0), w.eq(0)));
		}

		solver.add(
			...connectedLoopConstraints(context, this.grid, edges.variables)
		);

		return {
			output: shading.output,
			keyAssignments: [
				...edges.keyAssignments,
				...shading.keyAssignments,
			],
			decodeSolution(model, output) {
				return {
					edges: edges.decodeSolution(model, output),
					shading: shading.decodeSolution(model, output),
				};
			},
			renderScene: (solution: YajilinSolution) => {
				const scene = renderPaths(solution.edges);
				for (const [vertex, { value, heading }] of this.clues) {
					scene.marks.push(
						givenAt(vertex.center.add([1, 1]), {
							kind: 'arrow',
							value,
							direction: heading,
						})
					);
				}
				for (const [vertex, shaded] of solution.shading) {
					if (shaded === 1) {
						const [x, y] = vertex.center.add([1, 1]);
						scene.marks.push({
							kind: 'shade',
							x,
							y,
							layer: 'answer',
						});
					}
				}
				return scene;
			},
		};
	}
}
