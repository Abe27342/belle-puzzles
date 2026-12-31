import {
	LatticePatch,
	type LatticeFace,
	type LatticeGraphTypes,
} from '../graph/lattice-graph.js';
import type { PeriodicTiling } from '../graph/periodic-tiling.js';
import { hexagonalTiling, triangularTiling } from '../graph/tilings.js';
import type { LatticeAddress } from '../lattice-address.js';
import {
	gridCells,
	type CellGridType,
	type GridAddress,
	type GridCell,
	type GridDocument,
} from './ast.js';

type Representative<T extends CellGridType> = NonNullable<
	GridAddress<T>['representative']
>;

/** Graph types for the supported lattice geometries, without erasing face identity. */
export type LatticeGridTypes = {
	[K in CellGridType]: LatticeGraphTypes<Representative<K>>;
}[CellGridType];

/** A parsed board with one canonical face per present cell, shared across layers. */
export type LatticeGrid<T extends CellGridType = CellGridType> = {
	[K in T]: {
		readonly gridType: K;
		readonly patch: LatticePatch<Representative<K>>;
		/** Original AST nodes in layer order, keyed by their face in this patch. */
		readonly cells: ReadonlyMap<
			LatticeFace<Representative<K>>,
			readonly GridCell<K>[]
		>;
	};
}[T];

/** Select the document's tiling and omit holes without shifting the remaining cells. */
export function createLatticeGrid(
	document: GridDocument<'hexagonal'>
): LatticeGrid<'hexagonal'>;
export function createLatticeGrid(
	document: GridDocument<'triangular'>
): LatticeGrid<'triangular'>;
export function createLatticeGrid(
	document: GridDocument<CellGridType>
): LatticeGrid;
export function createLatticeGrid(
	document: GridDocument<CellGridType>
): LatticeGrid {
	switch (document.gridType) {
		case 'hexagonal':
			return materialize(document.gridType, hexagonalTiling, [
				...gridCells(document),
			]);
		case 'triangular':
			return materialize(document.gridType, triangularTiling, [
				...gridCells(document),
			]);
	}
}

function materialize<T extends CellGridType, R>(
	gridType: T,
	tiling: PeriodicTiling<R>,
	entries: readonly { address: LatticeAddress<R>; slots: GridCell<T>[] }[]
) {
	const patch = new LatticePatch(
		tiling,
		entries.map(({ address }) => address)
	);
	const cells = new Map(
		entries.map(({ address, slots }) => [patch.getFace(address), slots])
	);
	return { gridType, patch, cells };
}
