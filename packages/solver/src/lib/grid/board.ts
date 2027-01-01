import {
	CartesianGridGraph,
	type CartesianGraphTypes,
} from '../graph/cartesian-grid.js';
import {
	LatticePatch,
	type LatticeGraphTypes,
} from '../graph/lattice-graph.js';
import { hexagonalTiling, triangularTiling } from '../graph/tilings.js';
import type { TriangleRepresentative } from '../lattice-address.js';
import {
	gridCells,
	type GridCell,
	type GridDocument,
	type GridType,
} from './ast.js';

interface BoardGeometry {
	square: { graph: CartesianGridGraph; types: CartesianGraphTypes };
	hexagonal: { graph: LatticePatch; types: LatticeGraphTypes };
	triangular: {
		graph: LatticePatch<TriangleRepresentative>;
		types: LatticeGraphTypes<TriangleRepresentative>;
	};
}

export type BoardGraph<T extends GridType = GridType> =
	BoardGeometry[T]['graph'];
export type BoardGraphTypes<T extends GridType = GridType> =
	BoardGeometry[T]['types'];
export type BoardFace<T extends GridType = GridType> =
	BoardGraphTypes<T>['face'];

/** Topology alone, whether or not the puzzle came from a grid document. */
export type Board<T extends GridType = GridType> = {
	[K in T]: { readonly gridType: K; readonly graph: BoardGraph<K> };
}[T];

/** Each canonical face retains its original syntax nodes in layer order. */
export type ParsedBoard<T extends GridType = GridType> = {
	[K in T]: Board<K> & {
		readonly document: GridDocument<K>;
		readonly cells: ReadonlyMap<BoardFace<K>, readonly GridCell<K>[]>;
	};
}[T];

/** Materialize present cells in source order, without shifting cells beyond holes. */
export function materializeBoard<T extends GridType>(
	document: GridDocument<T>
): ParsedBoard<T>;
export function materializeBoard(document: GridDocument): ParsedBoard {
	switch (document.gridType) {
		case 'square':
			return {
				gridType: document.gridType,
				document,
				...materializePatch(
					[...gridCells(document)],
					(addresses) => new CartesianGridGraph(addresses)
				),
			};
		case 'hexagonal':
			return {
				gridType: document.gridType,
				document,
				...materializePatch(
					[...gridCells(document)],
					(addresses) => new LatticePatch(hexagonalTiling, addresses)
				),
			};
		case 'triangular':
			return {
				gridType: document.gridType,
				document,
				...materializePatch(
					[...gridCells(document)],
					(addresses) => new LatticePatch(triangularTiling, addresses)
				),
			};
	}
}

function materializePatch<A, S, G, F>(
	entries: readonly { address: A; slots: S }[],
	create: (addresses: A[]) => G & { getFace(address: A): F }
) {
	const graph = create(entries.map((entry) => entry.address));
	const cells = new Map(
		entries.map(({ address, slots }) => [graph.getFace(address), slots])
	);
	return { graph, cells };
}
