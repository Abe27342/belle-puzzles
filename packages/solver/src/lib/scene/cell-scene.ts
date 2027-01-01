import type { CartesianGridGraph, GridFace } from '../graph/cartesian-grid.js';
import type { LatticeFace, LatticePatch } from '../graph/lattice-graph.js';
import type { ParsedBoard } from '../grid/board.js';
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

type SquareBoard = CartesianGridGraph | ParsedBoard<'square'>;
type LatticeGrid = ParsedBoard<Exclude<GridType, 'square'>>;
export type SceneBoard = SquareBoard | LatticeGrid;
export type SceneFace<G extends SceneBoard> = G extends LatticeGrid
	? ReturnType<G['graph']['getFace']>
	: GridFace;
export type SceneTile<G extends SceneBoard> =
	| CellTile
	| ([G] extends [SquareBoard] ? FaceTile : never);
type SceneFor<G extends SceneBoard> = Extract<
	PuzzleScene,
	{
		type: G extends { gridType: infer K } ? K : 'square';
	}
>;

type RendererArgs<G extends SceneBoard, S> = [
	board: G,
	options?: CellSceneOptions<G, S>
];

function isLattice<S>(
	args: RendererArgs<SquareBoard, S> | RendererArgs<LatticeGrid, S>
): args is RendererArgs<LatticeGrid, S> {
	return 'gridType' in args[0] && args[0].gridType !== 'square';
}

/** Render tiles and shared borders without exposing coordinates to puzzle code. */
export function createCellSceneRenderer<G extends SceneBoard, TSolution = void>(
	board: G,
	options?: CellSceneOptions<G, TSolution>
): (solution: TSolution) => SceneFor<G>;
export function createCellSceneRenderer<TSolution>(
	...args:
		| RendererArgs<SquareBoard, TSolution>
		| RendererArgs<LatticeGrid, TSolution>
): (solution: TSolution) => PuzzleScene {
	if (isLattice(args)) {
		const [board, options = {}] = args;
		// Narrow before collecting marks so only triangle addresses carry orientations.
		if (board.gridType === 'hexagonal') {
			return (solution) => ({
				type: 'hexagonal',
				...collectCellMarks(board.graph, options, solution),
			});
		}
		return (solution) => ({
			type: 'triangular',
			...collectCellMarks(board.graph, options, solution),
		});
	}
	const [board, options = {}] = args;
	const grid = 'graph' in board ? board.graph : board;
	return (solution: TSolution): CartesianScene => {
		const marks: SceneMark[] = [...(options.marks ?? [])];
		for (const face of grid.faces()) {
			const [x, y] = face.center;
			for (const { tile, layer } of options.tiles?.(face, solution) ??
				[]) {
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
	};
}

/** Choose tiles and shared borders independently of how the scene encodes their positions. */
export interface CellSceneOptions<G extends SceneBoard, TSolution = void>
	extends CellCallbacks<SceneFace<G>, SceneTile<G>, TSolution> {
	/** Cartesian marks not attached to cells, such as Mainarizumu edge clues. */
	marks?: [G] extends [SquareBoard] ? readonly SceneMark[] : never;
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
	}: CellCallbacks<LatticeFace<NoInfer<R>>, CellTile, TSolution>,
	solution: TSolution
) {
	const cells: LatticeAddress<R>[] = [];
	const marks: CellMark<R>[] = [];
	for (const face of patch.faces()) {
		const at = face.address;
		cells.push(at);
		if (tiles) {
			for (const { tile, layer } of tiles(face, solution)) {
				marks.push({ ...tile, layer, at });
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
