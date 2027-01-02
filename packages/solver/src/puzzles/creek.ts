import { registerPuzzle } from '../catalog.js';
import { Shade } from '../lib/grid/shading.js';
import {
	CellValuePuzzle,
	constant,
	createCellValueModel,
	parseNumber,
	parseVertexClues,
	rectangularBoard,
	type ContextExtended,
	type Solver,
	type GridVertex,
	type SceneMark,
	type VertexGridSizeProps,
} from '../lib/index.js';

export class CreekPuzzle extends CellValuePuzzle<Shade> {
	static readonly example = `1..1
.11.
.11.
1..1`;
	static {
		registerPuzzle({
			name: 'Creek',
			instructions:
				'Enter a rectangular grid of vertex clues (0-4) counting adjacent shaded cells. Use dots for empty vertices.',
			parser: CreekPuzzle,
		});
	}

	readonly clues = new Map<GridVertex, number>();
	readonly cellGivens = { marks: [] as SceneMark[] };
	constructor(size: VertexGridSizeProps) {
		super(rectangularBoard(size));
		for (const edge of this.grid.edges()) {
			this.output.edges.set(edge, constant(' '));
		}
	}
	static fromText(text: string) {
		const { givens, ...size } = parseVertexClues(text, ([value], coord) =>
			parseNumber(value, coord)
		);
		const puzzle = new CreekPuzzle(size);
		for (const { coord, value } of givens) {
			if (value > 4) {
				throw new Error(
					`Expected a Creek clue from 0 to 4 at ${coord}`
				);
			}
			const vertex = puzzle.grid.getVertex(coord);
			const [x, y] = vertex.center;
			puzzle.clues.set(vertex, value);
			puzzle.output.vertices.set(vertex, constant(String(value)));
			puzzle.cellGivens.marks.push({
				kind: 'vertex-number',
				layer: 'given',
				x,
				y,
				value,
			});
		}
		return puzzle;
	}
	buildModel(context: ContextExtended<string>, solver: Solver<string>) {
		const model = createCellValueModel(context, solver, this, {
			values: [Shade.White, Shade.Black],
			glyphs: { [Shade.White]: '.', [Shade.Black]: '#' },
			scene: {
				tile: (value) => ({
					kind: value === Shade.Black ? 'shade' : 'blank',
				}),
			},
		});
		solver.add(
			context
				.graphConstraints(this.grid)
				.isConnected(model.variables, (value) => value.eq(Shade.White))
		);
		for (const [vertex, count] of this.clues) {
			const shaded = Array.from(vertex.incidentFaces(), (face) =>
				model.variables.forceGet(face).eq(Shade.Black)
			);
			solver.add(
				count > shaded.length
					? context.off
					: context.Exactly(shaded, count)
			);
		}
		return model;
	}
}
