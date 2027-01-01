import type { Solver } from 'z3-solver';
import { outputFactories } from '../cartesian-grid-puzzle.js';
import type { ContextExtended } from '../puzzle.js';
import type { CellGivens } from '../scene/value-scene.js';
import type { GridType } from './ast.js';
import type { BoardFace, BoardGraphTypes, ParsedBoard } from './board.js';
import { createCellValueModel } from './cell-value-model.js';

export enum Shade {
	White = 0,
	Black = 1,
}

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
			values: [Shade.White, Shade.Black],
			glyphs: (face) => ({
				[Shade.White]: whiteGlyph(face),
				[Shade.Black]: '#',
			}),
			scene: {
				tile: (shade) => ({
					kind: shade === Shade.Black ? 'shade' : 'blank',
				}),
			},
		}
	);
	const { variables } = model;
	let roots = knownWhite ? [knownWhite] : undefined;
	for (const edge of board.graph.edges()) {
		const [a, b] = edge.incidentFaces();
		if (a && b) {
			solver.add(
				context.Or(
					variables.forceGet(a).eq(Shade.White),
					variables.forceGet(b).eq(Shade.White)
				)
			);
			roots ??= [a, b];
		}
	}
	solver.add(
		context
			.graphConstraints<BoardGraphTypes>(board.graph)
			.isConnected(variables, (value) => value.eq(Shade.White), roots)
	);
	return model;
}
