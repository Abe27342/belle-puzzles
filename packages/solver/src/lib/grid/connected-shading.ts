import type { ContextExtended } from '../puzzle.js';
import type { Board, BoardGraphTypes, ParsedBoard } from './board.js';
import { withBoardTextOutput } from './board-output.js';
import { Shade, type createShadingModel } from './shading.js';

export function withShadingOutput(
	board: ParsedBoard,
	model: ReturnType<typeof createShadingModel>
) {
	return withBoardTextOutput(board, model);
}

export function blackCellsConnected(
	context: ContextExtended<string>,
	board: Board,
	{ variables }: ReturnType<typeof createShadingModel>
) {
	return context
		.graphConstraints<BoardGraphTypes>(board.graph)
		.isConnected(variables, (value) => value.eq(Shade.Black));
}

export function noBlackSquares(
	context: ContextExtended<string>,
	board: Board<'square'>,
	{ variables }: ReturnType<typeof createShadingModel>
) {
	const constraints = [];
	for (const vertex of board.graph.vertices()) {
		const faces = [...vertex.incidentFaces()];
		if (faces.length === 4) {
			constraints.push(
				context.Some(
					faces.map((face) =>
						variables.forceGet(face).eq(Shade.White)
					)
				)
			);
		}
	}
	return context.All(constraints);
}
