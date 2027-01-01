import type { Solver } from 'z3-solver';
import { outputFactories } from '../cartesian-grid-puzzle.js';
import type { ContextExtended } from '../puzzle.js';
import type { CellGivens } from '../scene/value-scene.js';
import type { GridType } from './ast.js';
import type { Board, BoardFace, BoardGraphTypes } from './board.js';
import {
	createCellValueModel,
	type CellValueModel,
} from './cell-value-model.js';

export enum Shade {
	White = 0,
	Black = 1,
}

export function createShadingModel(
	context: ContextExtended<string>,
	solver: Solver<string>,
	{ board, cellGivens }: { board: Board; cellGivens: CellGivens<GridType> },
	whiteGlyph: (face: BoardFace) => string
) {
	const output =
		board.gridType === 'square' && !cellGivens.rooms
			? outputFactories.faceOnlyGrid(board.graph)
			: undefined;
	return createCellValueModel(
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
}

export function blackCellsIndependent(
	context: ContextExtended<string>,
	board: Board,
	{ variables }: CellValueModel<Shade, GridType>
) {
	const constraints = [];
	for (const edge of board.graph.edges()) {
		const [a, b] = edge.incidentFaces();
		if (a && b) {
			constraints.push(
				context.Or(
					variables.forceGet(a).eq(Shade.White),
					variables.forceGet(b).eq(Shade.White)
				)
			);
		}
	}
	return context.All(constraints);
}

export function whiteCellsConnected(
	context: ContextExtended<string>,
	board: Board,
	{ variables }: CellValueModel<Shade, GridType>,
	knownWhite?: BoardFace
) {
	return context
		.graphConstraints<BoardGraphTypes>(board.graph)
		.isConnected(
			variables,
			(value) => value.eq(Shade.White),
			knownWhite ? [knownWhite] : undefined
		);
}
