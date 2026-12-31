import {
	CartesianGridGraph,
	type CartesianGraphTypes,
} from '../graph/cartesian-grid.js';
import { Point } from '../graph/point.js';
import {
	gridCells,
	type CellGridType,
	type GridCell,
	type GridDocument,
} from './ast.js';
import {
	createLatticeGrid,
	type LatticeGrid,
	type LatticeGridTypes,
} from './lattice-grid.js';

export type CellGraphTypes = CartesianGraphTypes | LatticeGridTypes;
export type CellFace = CellGraphTypes['face'];

/** A board with one canonical graph face per present cell, in source order. */
export type CellGrid =
	| {
			readonly gridType: 'square';
			readonly document: GridDocument<'square'>;
			readonly patch: CartesianGridGraph;
			readonly cells: ReadonlyMap<
				CartesianGraphTypes['face'],
				readonly GridCell<'square'>[]
			>;
	  }
	| (LatticeGrid & { readonly document: GridDocument<CellGridType> });

export function createCellGrid(document: GridDocument): CellGrid {
	if (document.gridType !== 'square') {
		return { ...createLatticeGrid(document), document };
	}
	const { rows } = document.layers[0];
	const patch = new CartesianGridGraph({
		faceWidth: rows[0].slots.length,
		faceHeight: rows.length,
	});
	const cells = new Map(
		Array.from(
			gridCells(document),
			({ address, slots }) =>
				[patch.getFace(new Point(address.x, address.y)), slots] as const
		)
	);
	return { gridType: 'square', document, patch, cells };
}
