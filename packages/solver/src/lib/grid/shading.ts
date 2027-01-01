import type { Solver } from 'z3-solver';
import { outputFactories } from '../cartesian-grid-puzzle.js';
import type { ContextExtended } from '../puzzle.js';
import type { CellGivens } from '../scene/value-scene.js';
import type { GridType } from './ast.js';
import type { BoardFace, BoardGraphTypes, ParsedBoard } from './board.js';
import { createCellValueModel } from './cell-value-model.js';

/** Hitori and Kuromasu both require independent black cells and connected white cells. */
export function createShadingModel(
	context: ContextExtended<string>,
	solver: Solver<string>,
	{
		board,
		cellGivens,
	}: { board: ParsedBoard; cellGivens: CellGivens<GridType> },
	whiteGlyph: (face: BoardFace) => string,
	knownWhite?: BoardFace
) {
	const output =
		board.gridType === 'square'
			? outputFactories.faceOnlyGrid(board.graph)
			: undefined;
	const model = createCellValueModel(
		context,
		solver,
		{ board, output, cellGivens },
		{
			values: [0, 1],
			glyphs: (face) => ({ 0: whiteGlyph(face), 1: '#' }),
			scene: { tile: (shade) => ({ kind: shade ? 'shade' : 'blank' }) },
		}
	);
	const { variables } = model;
	let roots = knownWhite ? [knownWhite] : undefined;
	for (const edge of board.graph.edges()) {
		const [a, b] = edge.incidentFaces();
		if (a && b) {
			solver.add(variables.forceGet(a).add(variables.forceGet(b)).le(1));
			roots ??= [a, b];
		}
	}
	solver.add(
		context
			.graphConstraints<BoardGraphTypes>(board.graph)
			.isConnected(variables, (value) => value.eq(0), roots)
	);
	return model;
}
