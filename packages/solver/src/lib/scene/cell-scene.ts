import type { LatticeFace, LatticePatch } from '../graph/lattice-graph.js';
import type { Board, BoardFace, BoardGraph } from '../grid/board.js';
import type { GridType } from '../grid/ast.js';
import type { LatticeAddress } from '../lattice-address.js';
import type {
	CellMark,
	CartesianScene,
	CellTile,
	FaceTile,
	PuzzleScene,
	SceneMark,
} from './scene.js';

export type BoardTile<G extends GridType> =
	| CellTile
	| { kind: 'blank' }
	| ([G] extends ['square'] ? FaceTile : never);
export type BoardScene<G extends GridType> = Extract<PuzzleScene, { type: G }>;

const renderers: {
	[K in GridType]: <S>(
		graph: BoardGraph<K>,
		options: CellSceneOptions<K, S>,
		solution: S
	) => BoardScene<K>;
} = {
	square: renderSquare,
	hexagonal: (graph, options, solution) => ({
		type: 'hexagonal',
		...collectCellMarks(graph, options, solution),
	}),
	triangular: (graph, options, solution) => ({
		type: 'triangular',
		...collectCellMarks(graph, options, solution),
	}),
};

/** Render tiles and shared borders without exposing coordinates to puzzle code. */
export function createCellSceneRenderer<G extends GridType, TSolution = void>(
	board: Board<G>,
	options: CellSceneOptions<G, TSolution> = {}
): (solution: TSolution) => BoardScene<G> {
	const type: G = board.gridType;
	return (solution) => renderers[type](board.graph, options, solution);
}

function renderSquare<S>(
	grid: BoardGraph<'square'>,
	options: CellSceneOptions<'square', S>,
	solution: S
): CartesianScene {
	const marks: SceneMark[] = [...(options.marks ?? [])];
	for (const face of grid.faces()) {
		const [x, y] = face.center;
		for (const { tile, layer } of options.tiles?.(face, solution) ?? []) {
			if (tile.kind !== 'blank') {
				marks.push({ ...tile, layer, x, y });
			}
		}
		if (options.border) {
			for (const side of ['right', 'bottom'] as const) {
				const neighbor = side === 'right' ? face.right : face.down;
				const layer =
					neighbor.isInBounds() &&
					options.border(face, neighbor, solution);
				if (layer) {
					marks.push({ kind: 'border', layer, side, x, y });
				}
			}
		}
	}
	return {
		type: 'square',
		faceWidth: grid.faceWidth,
		faceHeight: grid.faceHeight,
		marks,
	};
}

/** Choose tiles and shared borders independently of how the scene encodes their positions. */
export interface CellSceneOptions<G extends GridType, TSolution = void>
	extends CellCallbacks<BoardFace<G>, BoardTile<G>, TSolution> {
	/** Cartesian marks not attached to cells, such as Mainarizumu edge clues. */
	marks?: [G] extends ['square'] ? readonly SceneMark[] : never;
}

interface CellCallbacks<TFace, TTile, TSolution> {
	/** A cell can carry several marks, such as a label over shading. */
	tiles?(
		face: TFace,
		solution: TSolution
	): Iterable<{ tile: TTile; layer: SceneMark['layer'] }>;
	/** Called once per shared edge. Lattice faces are supplied in input order. */
	border?(
		a: TFace,
		b: TFace,
		solution: TSolution
	): SceneMark['layer'] | undefined;
}

function collectCellMarks<R, TSolution>(
	patch: LatticePatch<R>,
	{
		tiles,
		border,
	}: CellCallbacks<LatticeFace<NoInfer<R>>, BoardTile<GridType>, TSolution>,
	solution: TSolution
) {
	const cells: LatticeAddress<R>[] = [];
	const marks: CellMark<R>[] = [];
	for (const face of patch.faces()) {
		const at = face.address;
		cells.push(at);
		if (tiles) {
			for (const { tile, layer } of tiles(face, solution)) {
				if (tile.kind !== 'blank') {
					marks.push({ ...tile, layer, at });
				}
			}
		}
	}
	if (border) {
		for (const edge of patch.edges()) {
			const [a, b] = edge.incidentFaces();
			if (b) {
				const layer = border(a, b, solution);
				if (layer) {
					marks.push({
						kind: 'cell-border',
						layer,
						from: a.address,
						to: b.address,
					});
				}
			}
		}
	}
	return { cells, marks };
}
