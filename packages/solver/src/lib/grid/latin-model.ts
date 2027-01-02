import {
	CellValuePuzzle,
	createCellValueModel,
	outputFactories,
	type Board,
	type CartesianGridGraph,
	type CellValueModel,
	type Context,
	type ContextExtended,
	type CreateOutput,
	type GridFace,
	type Solver,
	type ValueSceneOptions,
} from '../index.js';

/** Adds all-different within each supplied group only. No domains, givens or cross-group constraints. */
export function addDistinctGroups(
	context: Context<string>,
	solver: Solver<string>,
	variables: CellValueModel<number>['variables'],
	groups: Iterable<readonly GridFace[]>
) {
	for (const group of groups) {
		solver.add(
			context.Distinct(...group.map((face) => variables.forceGet(face)))
		);
	}
}

/** Adds all-different to each row and column only. No domain, blank exceptions, blocks or diagonals. */
export function addLatinConstraints(
	context: Context<string>,
	solver: Solver<string>,
	grid: CartesianGridGraph,
	variables: CellValueModel<number>['variables']
) {
	addDistinctGroups(context, solver, variables, grid.faceLines());
}

/**
 * Square grid with fixed givens and symbols 1..symbolCount once per row and
 * column. A short alphabet allows repeated zeros. No region or clue rules.
 */
export abstract class LatinPuzzle extends CellValuePuzzle<number> {
	protected constructor(
		board: Board<'square'>,
		readonly givens: Map<GridFace, number>,
		readonly symbolCount = board.graph.faceWidth,
		createOutput: CreateOutput = outputFactories.faceOnlyGrid
	) {
		super(board, createOutput);
		const size = this.grid.faceWidth;
		if (!size || size !== this.grid.faceHeight) {
			throw new Error('Expected a nonempty square grid');
		}
		if (symbolCount < 1 || symbolCount > size) {
			throw new Error(`Expected between 1 and ${size} symbols`);
		}
		for (const [face, value] of givens) {
			if (value < 1 || value > symbolCount) {
				throw new Error(
					`Given at ${face.coord()} must be between 1 and ${symbolCount}`
				);
			}
		}
	}

	get cellGivens(): ValueSceneOptions<'square'> {
		return { givens: this.givens };
	}

	/**
	 * Restricts cells to the symbols, fixes givens and makes rows and columns
	 * distinct. With fewer symbols than cells per line, also admits zero and
	 * requires each nonzero symbol exactly once instead. No edge or frame rules.
	 */
	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const symbols = Array.from(
			{ length: this.symbolCount },
			(_, i) => i + 1
		);
		const blanks = this.symbolCount < this.grid.faceWidth;
		const model = createCellValueModel(context, solver, this, {
			values: blanks ? [0, ...symbols] : symbols,
			fixedValues: this.givens,
			scene: this.cellGivens,
		});
		if (!blanks) {
			addLatinConstraints(context, solver, this.grid, model.variables);
			return model;
		}
		for (const line of this.grid.faceLines()) {
			const cells = line.map((face) => model.variables.forceGet(face));
			for (const symbol of symbols) {
				solver.add(
					context.Exactly(
						cells.map((cell) => cell.eq(symbol)),
						1
					)
				);
			}
		}
		return model;
	}
}
