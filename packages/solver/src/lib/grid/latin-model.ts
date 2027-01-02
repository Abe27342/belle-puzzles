import {
	CellValuePuzzle,
	createCellValueModel,
	outputFactories,
	type Board,
	type ContextExtended,
	type CreateOutput,
	type GridFace,
	type Solver,
	type ValueSceneOptions,
} from '../index.js';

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
		for (const line of [
			...this.grid.faceRows(),
			...this.grid.faceColumns(),
		]) {
			const cells = line.map((face) => model.variables.forceGet(face));
			if (blanks) {
				// Only zero (a blank) may repeat.
				for (const symbol of symbols) {
					solver.add(
						context.Exactly(
							cells.map((cell) => cell.eq(symbol)),
							1
						)
					);
				}
			} else {
				solver.add(context.Distinct(...cells));
			}
		}
		return model;
	}
}
