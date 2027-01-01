import type { Solver } from 'z3-solver';
import { graphModel } from './puzzle.js';
import type { Board } from './grid/board.js';
import type { CellValueSolution } from './grid/cell-value-model.js';
import type { CartesianScene } from './scene/scene.js';
import { renderCellGivens, type CellGivens } from './scene/value-scene.js';
import {
	CartesianGraphTypes,
	CartesianGridGraph,
	type GridSizeProps,
} from './graph/index.js';
import {
	constantGraphOutput,
	constant,
	GraphDisplay,
	GraphOutput,
} from './graph-output.js';
import type {
	BuiltPuzzle,
	ContextExtended,
	PuzzleDefinition,
	PuzzleModel,
} from './puzzle.js';

export function rectangularBoard(size: GridSizeProps): Board<'square'> {
	return { gridType: 'square', graph: CartesianGridGraph.rectangle(size) };
}

export type CreateOutput = (
	grid: CartesianGridGraph
) => GraphOutput<CartesianGraphTypes>;

export const cdot = '·';

const linedGrid: CreateOutput = (grid) => {
	const output = constantGraphOutput<CartesianGraphTypes>(grid, {
		vertices: cdot,
		edges: '',
		faces: ' ',
	});

	for (const edge of grid.edges()) {
		output.edges.set(edge, constant(edge.isHorizontal ? '-' : '|'));
	}

	return output;
};

const vertexOnlyGrid: CreateOutput = (grid) =>
	constantGraphOutput<CartesianGraphTypes>(grid, {
		vertices: cdot,
		edges: '',
		faces: '',
	});

const faceOnlyGrid: CreateOutput = (grid) =>
	constantGraphOutput<CartesianGraphTypes>(grid, {
		vertices: '',
		edges: '',
		faces: cdot,
	});

/** Paths occupy the gaps between cells, with no outer frame. */
const cellPathGrid: CreateOutput = (grid) => {
	const output = faceOnlyGrid(grid);
	output.edgePlacement = 'across';
	return output;
};

export const outputFactories = {
	/**
	 * @returns A factory for rendering vertices, edges, and faces.
	 */
	linedGrid,
	/**
	 * @returns A factory for rendering output only for vertices.
	 */
	vertexOnlyGrid,
	/**
	 * @returns A factory for rendering output only for vertices.
	 */
	faceOnlyGrid,
	cellPathGrid,
} as const;

/**
 * Convenience class for Cartesian grid puzzles.
 */
export abstract class CartesianGridPuzzle<
	TSolution = GraphDisplay<CartesianGraphTypes>
> implements PuzzleDefinition<TSolution>
{
	public get grid() {
		return this.board.graph;
	}
	public readonly output: GraphOutput<CartesianGraphTypes>;

	constructor(
		public readonly board: Board<'square'>,
		createOutput: CreateOutput = linedGrid
	) {
		this.output = createOutput(this.grid);
	}

	public build(context: ContextExtended<string>, solver: Solver<string>) {
		return cartesianModel(this.grid, this.buildModel(context, solver));
	}

	/**
	 * Build constraints and graph bindings without deciding how to lay out text.
	 * The base `build` resolves those bindings once per solution, sharing the
	 * display between the solution decoder and the Cartesian text renderer.
	 *
	 * Other geometries can use `graphModel` with a different text layout.
	 * For example, Fillomino's `build` uses `withBoardTextOutput` to select
	 * a layout without changing its constraints or face bindings.
	 */
	public abstract buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): BuiltPuzzle<CartesianGraphTypes, TSolution>;
}

/** A parsed puzzle can draw its clues without constructing a solver model. */
export abstract class PreviewPuzzle<
	TSolution
> extends CartesianGridPuzzle<TSolution> {
	abstract preview(): CartesianScene;

	static preview(
		this: { fromText(text: string): PreviewPuzzle<unknown> },
		text: string
	) {
		return this.fromText(text).preview();
	}
}

/** Use one renderer for both the bare puzzle and its solved diagrams. */
export abstract class DiagramPuzzle<
	TSolution
> extends PreviewPuzzle<TSolution> {
	abstract get sceneRenderer(): (solution?: TSolution) => CartesianScene;

	preview() {
		return this.sceneRenderer();
	}
}

/** Cartesian puzzles with one solution value per playable cell. */
export abstract class CellValuePuzzle<V extends number> extends PreviewPuzzle<
	CellValueSolution<V>
> {
	abstract readonly cellGivens: CellGivens;

	preview() {
		return renderCellGivens(this.board, this.cellGivens);
	}
}

/** Resolve graph bindings once for both the decoded solution and its text. */
export function cartesianModel<TSolution>(
	grid: CartesianGridGraph,
	model: BuiltPuzzle<CartesianGraphTypes, TSolution>
): PuzzleModel<TSolution> {
	return graphModel(model, (display) => renderCartesianGrid(grid, display));
}

// A multi-geometry model can resolve a wider set of keys. Layout only needs
// to look up elements from this particular grid, never iterate those maps.
type CartesianDisplay = {
	[K in 'vertices' | 'edges' | 'faces']: Pick<
		GraphDisplay<CartesianGraphTypes>[K],
		'get'
	>;
} & Pick<GraphDisplay<CartesianGraphTypes>, 'edgePlacement'>;

/**
 * Lay out resolved bindings without interpreting their values or Z3 sorts.
 * Omit whitespace-only vertex rows and explicitly empty face/edge rows.
 */
export function renderCartesianGrid(
	grid: CartesianGridGraph,
	display: CartesianDisplay
): string {
	const rows: { values: string[]; horizontalEdges: boolean }[] = [];
	const across = display.edgePlacement === 'across';
	const { minX, minY, maxX, maxY } = grid.bounds;
	for (let y = minY; y <= maxY + 1; y++) {
		const contentLine: string[] = [];
		const verticalEdgeLine: string[] = [];
		for (let x = minX; x <= maxX + 1; x++) {
			const current = grid.getVertex([x, y]);
			contentLine.push(
				display.vertices.get(current) ??
					(current.isInBounds() ? cdot : ' ')
			);
			if (x <= maxX) {
				const edge = grid.getEdge(current, current.right);
				contentLine.push(display.edges.get(edge) ?? ' ');
			}
			if (y <= maxY) {
				const edge = grid.getEdge(current, current.down);
				verticalEdgeLine.push(
					display.edges.get(edge) ?? (edge.isInBounds() ? ' ' : '')
				);
				if (x <= maxX) {
					const face = grid.getFace([x, y]);
					verticalEdgeLine.push(
						face.isInBounds() ? display.faces.get(face) ?? ' ' : '~'
					);
				}
			}
		}
		if (
			contentLine.some(
				(value) => (across ? value : value.trim()).length > 0
			)
		) {
			rows.push({ values: contentLine, horizontalEdges: !across });
		}
		if (verticalEdgeLine.some((value) => value.length > 0)) {
			rows.push({ values: verticalEdgeLine, horizontalEdges: false });
		}
	}
	const widths: number[] = [];
	for (const { values } of rows) {
		values.forEach((value, column) => {
			widths[column] = Math.max(widths[column] ?? 0, value.length);
		});
	}
	return rows
		.map(
			({ values, horizontalEdges }) =>
				values
					.map((value, column) =>
						horizontalEdges &&
						column % 2 === 1 &&
						value.length === 1
							? value.repeat(widths[column])
							: value.padEnd(widths[column])
					)
					.join('') + '\n'
		)
		.join('');
}
