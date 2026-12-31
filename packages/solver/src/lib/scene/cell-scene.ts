import type { LatticeFace, LatticePatch } from '../graph/lattice-graph.js';
import type { LatticeAddress } from '../lattice-address.js';
import type { CellMark, CellTile } from './scene.js';

/** Supply the visible marks for a preview or a solution. */
export interface CellSceneOptions<R = never> {
	/** A cell can carry several marks, such as a label over shading. */
	tiles?(face: LatticeFace<R>): Iterable<CellTile>;
	/** Called once per shared edge, with the two faces in input order. */
	border?(
		a: LatticeFace<R>,
		b: LatticeFace<R>
	): CellTile['layer'] | undefined;
}

/** Collect marks by lattice address. The renderer supplies outlines around holes and the exterior. */
export function collectCellMarks<R>(
	patch: LatticePatch<R>,
	{ tiles, border }: CellSceneOptions<R>
) {
	const cells: LatticeAddress<R>[] = [];
	const marks: CellMark<R>[] = [];
	for (const face of patch.faces()) {
		const at = face.address;
		cells.push(at);
		if (tiles) {
			for (const tile of tiles(face)) {
				marks.push({ ...tile, at });
			}
		}
	}
	if (border) {
		for (const edge of patch.edges()) {
			const [a, b] = edge.incidentFaces();
			if (b) {
				const layer = border(a, b);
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
