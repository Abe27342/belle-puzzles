import type {
	LatticeAddress,
	TriangleRepresentative,
} from '../lattice-address.js';
import type { SourceSpan } from '../parsing/source-span.js';

export type GridType = 'square' | 'hexagonal' | 'triangular';

/** A slot's lattice address, including its orientation on triangular grids. */
export type GridAddress<T extends GridType> = T extends 'triangular'
	? LatticeAddress<TriangleRepresentative>
	: LatticeAddress;

/**
 * A parsed grid and all its layers in source order.
 *
 * @remarks
 * When `T` is a union, we form a union of complete documents so checking
 * `document.gridType` also narrows the addresses in `document.layers`.
 * For example, in the `'triangular'` branch every slot's address has a
 * `representative.up` flag. With `gridType: T` and `layers: GridLayer<T>[]`
 * on a single object type, only `gridType` would narrow.
 */
export type GridDocument<T extends GridType = GridType> = {
	[K in T]: {
		readonly type: 'grid';
		readonly gridType: K;
		/** Original input indexed by every node's span. */
		readonly source: string;
		readonly layers: readonly GridLayer<K>[];
		readonly span: SourceSpan;
	};
}[T];

/** One copy of the board, with its own clues but the same geometry as every other layer. */
export interface GridLayer<T extends GridType = GridType> {
	readonly type: 'layer';
	readonly header?: GridHeader;
	readonly rows: readonly GridRow<T>[];
	readonly span: SourceSpan;
}

/** Alternating `*` and `-` markers giving the first row's triangle orientations. */
export interface GridHeader {
	readonly type: 'header';
	readonly value: string;
	readonly span: SourceSpan;
}

/** One data line, with slots in left-to-right order. */
export interface GridRow<T extends GridType = GridType> {
	readonly type: 'row';
	readonly shift?: RowShift;
	readonly slots: readonly GridSlot<T>[];
	readonly span: SourceSpan;
}

/** `|` starts a hex grid; `<` and `>` shift the row half a cell relative to the previous row. */
export interface RowShift {
	readonly type: 'shift';
	readonly value: '|' | '<' | '>';
	readonly span: SourceSpan;
}

/** A position in a row. Both cells and holes occupy a lattice address. */
export type GridSlot<T extends GridType = GridType> = {
	readonly address: GridAddress<T>;
	readonly span: SourceSpan;
} & (
	| { readonly type: 'hole' }
	| { readonly type: 'cell'; readonly value: string }
);

/** A present cell, including an empty placeholder such as `.`. */
export type GridCell<T extends GridType = GridType> = Extract<
	GridSlot<T>,
	{ type: 'cell' }
>;

/** Count written positions, before interpreting them as faces, vertices or both. */
export function squareGridSize(document: GridDocument<'square'>) {
	const { rows } = document.layers[0];
	return { width: rows[0].slots.length, height: rows.length };
}

/** Visit present cells in input order, pairing corresponding slots across layers. */
export function* gridCells<T extends GridType>(document: GridDocument<T>) {
	const layers: readonly GridLayer<T>[] = document.layers;
	for (const [y, row] of layers[0].rows.entries()) {
		for (const [x, slot] of row.slots.entries()) {
			if (slot.type === 'hole') {
				continue;
			}
			const slots = layers.map((layer) => {
				const cell = layer.rows[y].slots[x];
				if (cell.type !== 'cell') {
					throw new Error('Inconsistent grid geometry.');
				}
				return cell;
			});
			yield { address: slot.address, slots };
		}
	}
}
