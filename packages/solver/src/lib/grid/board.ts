import {
	CartesianGridGraph,
	type CartesianGraphTypes,
} from '../graph/cartesian-grid.js';
import {
	LatticePatch,
	type LatticeGraphTypes,
} from '../graph/lattice-graph.js';
import { hexagonalTiling, triangularTiling } from '../graph/tilings.js';
import type { PeriodicTiling } from '../graph/periodic-tiling.js';
import type {
	LatticeAddress,
	TriangleRepresentative,
} from '../lattice-address.js';
import {
	gridCells,
	squareGridSize,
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
		case 'square': {
			const { width, height } = squareGridSize(document);
			const graph = new CartesianGridGraph({
				faceWidth: width,
				faceHeight: height,
			});
			return {
				gridType: document.gridType,
				document,
				graph,
				cells: indexCells(graph, gridCells(document)),
			};
		}
		case 'hexagonal':
			return {
				gridType: document.gridType,
				document,
				...materializePatch(hexagonalTiling, [...gridCells(document)]),
			};
		case 'triangular':
			return {
				gridType: document.gridType,
				document,
				...materializePatch(triangularTiling, [...gridCells(document)]),
			};
	}
}

function materializePatch<R, S>(
	tiling: PeriodicTiling<R>,
	entries: readonly { address: LatticeAddress<R>; slots: S }[]
) {
	const graph = new LatticePatch(
		tiling,
		entries.map((entry) => entry.address)
	);
	return { graph, cells: indexCells(graph, entries) };
}

function indexCells<A, F, S>(
	graph: { getFace(address: A): F },
	entries: Iterable<{ address: A; slots: S }>
) {
	return new Map(
		Array.from(
			entries,
			({ address, slots }) => [graph.getFace(address), slots] as const
		)
	);
}
