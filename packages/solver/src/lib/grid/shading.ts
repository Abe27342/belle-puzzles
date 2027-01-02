import type { Bool, Solver } from 'z3-solver';
import { outputFactories } from '../cartesian-grid-puzzle.js';
import type { ContextExtended } from '../puzzle.js';
import type { ValueSceneOptions } from '../scene/value-scene.js';
import type { GridType } from './ast.js';
import type { Board, BoardFace, BoardGraphTypes } from './board.js';
import {
	createBinaryCellModel,
	type CellModelSource,
} from './cell-value-model.js';

export enum Shade {
	White = 0,
	Black = 1,
}

interface ShadingOptions<G extends GridType> {
	whiteGlyph?: (face: BoardFace<G>) => string;
	tile?: ValueSceneOptions<G, Shade>['tile'];
	fixedValues?: Iterable<readonly [BoardFace<G>, Shade]>;
}

/**
 * Create one integer per present face, constrained only to White (0) or Black
 * (1) and to any explicit `fixedValues` equalities. Display clues and givens
 * do not fix colors. Neither predicate asserts a color; independence, counts,
 * connectivity and uniform-ring prohibitions must be added separately.
 */
export function createShadingModel<B extends Board>(
	context: ContextExtended<string>,
	solver: Solver<string>,
	{ board, cellGivens, output }: CellModelSource<B>,
	{ whiteGlyph, tile, fixedValues }: ShadingOptions<B['gridType']> = {}
) {
	const model = createBinaryCellModel<B>(
		context,
		solver,
		{
			board,
			cellGivens,
			output:
				output ??
				(board.gridType === 'square' && !cellGivens?.rooms
					? outputFactories.faceOnlyGrid(board.graph)
					: undefined),
		},
		{
			fixedValues,
			glyphs:
				tile && !whiteGlyph
					? undefined
					: (face) => ({
							[Shade.White]: whiteGlyph?.(face) ?? '.',
							[Shade.Black]: '#',
					  }),
			scene: {
				tile:
					tile ??
					((shade) => ({
						kind: shade === Shade.Black ? 'shade' : 'blank',
					})),
			},
		}
	);
	const isWhite = (face: BoardFace<B['gridType']>) =>
		model.variables.forceGet(face).eq(Shade.White);
	return { ...model, isBlack: model.isSelected, isWhite };
}

type ShadingModel<B extends Board> = ReturnType<typeof createShadingModel<B>>;

export function blackCellsIndependent<B extends Board>(
	context: ContextExtended<string>,
	board: B,
	{ isWhite }: ShadingModel<B>
) {
	const constraints = [];
	for (const [a, b] of board.graph.adjacentFacePairs('edge')) {
		constraints.push(context.Or(isWhite(a), isWhite(b)));
	}
	return context.All(constraints);
}

export function cellsConnected<B extends Board>(
	context: ContextExtended<string>,
	board: B,
	{ variables }: ShadingModel<B>,
	color: Shade,
	knownCell?: BoardFace<B['gridType']>
) {
	return context
		.graphConstraints<BoardGraphTypes<B['gridType']>>(board.graph)
		.isConnected(
			variables,
			(value) => value.eq(color),
			knownCell ? [knownCell] : undefined
		);
}

/** Each window longer than the allowed run must contain both colors. */
export function maxSameColorRun<F>(
	context: ContextExtended<string>,
	line: readonly F[],
	isBlack: (face: F) => Bool<string>,
	limit: number
) {
	const cells = line.map(isBlack);
	const constraints = [];
	for (let i = limit; i < cells.length; i++) {
		const window = cells.slice(i - limit, i + 1);
		constraints.push(context.Some(window), context.All(window).not());
	}
	return context.All(constraints);
}

/** A full interior ring is a 2x2 block on squares. Skip boundaries and holes. */
export function noUniformRings<B extends Board>(
	context: ContextExtended<string>,
	board: B,
	{ isWhite, isBlack }: ShadingModel<B>,
	color: Shade
) {
	const opposite = color === Shade.Black ? isWhite : isBlack;
	const constraints = [];
	for (const vertex of board.graph.vertices()) {
		if (vertex.isInterior()) {
			constraints.push(
				context.Some(Array.from(vertex.incidentFaces(), opposite))
			);
		}
	}
	return context.All(constraints);
}
