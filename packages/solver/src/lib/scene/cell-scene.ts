import type { LatticeFace, LatticePatch } from '../graph/lattice-graph.js';
import type { CellGridType } from '../grid/ast.js';
import type { LatticeGrid, LatticeGridTypes } from '../grid/lattice-grid.js';
import type { CartesianGridGraph, GridFace } from '../graph/cartesian-grid.js';
import type { LatticeAddress } from '../lattice-address.js';
import type {
	CellMark,
	CartesianScene,
	CellTile,
	FaceTile,
	PuzzleScene,
	SceneMark,
} from './scene.js';

export type CellFace = GridFace | LatticeGridTypes['face'];

/** Render the same face tiles and shared borders on any supported cell grid. */
export function createCellSceneRenderer<TSolution>(
	grid: CartesianGridGraph | LatticeGrid,
	options: CellSceneOptions<CellFace, CellTile, TSolution>
): (solution: TSolution) => PuzzleScene {
	if ('patch' in grid) {
		return createLatticeSceneRenderer(grid, options);
	}
	return (solution): CartesianScene => {
		const marks: SceneMark[] = [];
		for (const face of grid.faces()) {
			const [x, y] = face.center;
			for (const { tile, layer } of options.tiles?.(face, solution) ??
				[]) {
				marks.push({ ...tile, layer, x, y });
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
export interface CellSceneOptions<
	TFace,
	TTile extends FaceTile,
	TSolution = void
> {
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

type GridFaceOf<G extends LatticeGrid> = ReturnType<G['patch']['getFace']>;

/**
 * Create a renderer for a model's decoded solution, or call it without a
 * solution for a preview. Each call produces a fresh scene.
 */
export function createLatticeSceneRenderer<
	G extends LatticeGrid,
	TSolution = void
>(
	grid: G,
	options?: CellSceneOptions<GridFaceOf<G>, CellTile, TSolution>
): (solution: TSolution) => Extract<PuzzleScene, { type: G['gridType'] }>;
export function createLatticeSceneRenderer<
	T extends CellGridType,
	R,
	TSolution
>(
	grid: { gridType: T; patch: LatticePatch<R> },
	options: CellSceneOptions<LatticeFace<R>, CellTile, TSolution> = {}
) {
	return (solution: TSolution) => ({
		type: grid.gridType,
		...collectCellMarks(grid.patch, options, solution),
	});
}

function collectCellMarks<R, TSolution>(
	patch: LatticePatch<R>,
	{ tiles, border }: CellSceneOptions<LatticeFace<R>, CellTile, TSolution>,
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
