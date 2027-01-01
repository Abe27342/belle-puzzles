import { registerPuzzle } from '../catalog.js';
import {
	DiagramPuzzle,
	outputFactories,
	constant,
	createCellPathModel,
	createCellValueModel,
	Direction,
	parseNumberedArrow,
	parseFaceClues,
	sightLine,
	type BuiltPuzzle,
	type CartesianGraphTypes,
	type ContextExtended,
	type CellPathSolution,
	type Solver,
	type ParsedFaceClues,
	type CellValueSolution,
} from '../lib/index.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';

type YajilinClue = ReturnType<typeof parseNumberedArrow>;

export type YajilinPuzzleProps = ParsedFaceClues<YajilinClue>;

export interface YajilinSolution {
	edges: CellPathSolution;
	shading: CellValueSolution<0 | 1>;
}

export class YajilinPuzzle extends DiagramPuzzle<YajilinSolution> {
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

	readonly clues: YajilinPuzzleProps['givens'];

	constructor({ board, givens }: YajilinPuzzleProps) {
		super(board, outputFactories.cellPathGrid);
		this.clues = givens;
		for (const [face, { value, heading }] of givens) {
			this.output.faces.set(face, constant(`${value}${heading}`));
		}
	}

	static fromText(text: string) {
		const props = parseFaceClues(
			text,
			(values, coord) => parseNumberedArrow(values, coord, 'Yajilin'),
			{ gridCount: 2 }
		);
		return new YajilinPuzzle(props);
	}

	get sceneRenderer() {
		const renderPaths = createCellPathSceneRenderer(
			this.grid,
			Array.from(this.clues, ([face, { value, heading }]) => [
				face,
				{ kind: 'arrow', value, direction: heading },
			])
		);
		return (solution?: YajilinSolution) => {
			const scene = renderPaths(solution?.edges);
			for (const [face, shaded] of solution?.shading ?? []) {
				if (shaded === 1) {
					const [x, y] = face.center;
					scene.marks.push({ kind: 'shade', x, y, layer: 'answer' });
				}
			}
			return scene;
		};
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): BuiltPuzzle<CartesianGraphTypes, YajilinSolution> {
		const edges = createCellPathModel(
			context,
			solver,
			{ grid: this.grid, output: this.output },
			[0, 1]
		);
		const shading = createCellValueModel(
			context,
			solver,
			{ board: this.board, output: edges.output },
			{
				values: [0, 1] as const,
				bind: (output, face, binding) => {
					if (!this.clues.has(face)) {
						output.faces.set(face, binding);
					}
				},
				glyphs: { 0: '.', 1: '#' },
			}
		);

		const { Or, Exactly } = context;
		// Bind shaded faces to edge model
		const { degree, isConnectedLoop } = edges.constraints;
		for (const v of edges.dual.vertices()) {
			solver.add(
				context.Iff(
					degree(v, edges.variables).eq(0),
					this.clues.has(v.primal)
						? context.on
						: shading.variables.forceGet(v.primal).eq(1)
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
		for (const e of edges.dual.edges()) {
			const [v, w] = e.vertices.map((v) =>
				shading.variables.forceGet(v.primal)
			);
			solver.add(Or(v.eq(0), w.eq(0)));
		}

		solver.add(isConnectedLoop(edges.variables));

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
			renderScene: this.sceneRenderer,
		};
	}
}
