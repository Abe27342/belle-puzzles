import type {
	LatticeAddress,
	TriangleRepresentative,
} from '../lattice-address.js';
import type { SourceSpan } from '../parsing/source-span.js';

export type CellGridType = 'hexagonal' | 'triangular';
export type GridType = 'square' | CellGridType;

export type GridAddress<T extends GridType> = T extends 'triangular'
	? LatticeAddress<TriangleRepresentative>
	: LatticeAddress;

/** Distribute over the geometries so narrowing gridType also narrows slot addresses. */
export type GridDocument<T extends GridType = GridType> = {
	[K in T]: {
		readonly type: 'grid';
		readonly gridType: K;
		readonly layers: readonly GridLayer<K>[];
		readonly span: SourceSpan;
	};
}[T];

export interface GridLayer<T extends GridType = GridType> {
	readonly type: 'layer';
	readonly header?: GridHeader;
	readonly rows: readonly GridRow<T>[];
	readonly span: SourceSpan;
}

export interface GridHeader {
	readonly type: 'header';
	readonly value: string;
	readonly span: SourceSpan;
}

export interface GridRow<T extends GridType = GridType> {
	readonly type: 'row';
	readonly shift?: RowShift;
	readonly slots: readonly GridSlot<T>[];
	readonly span: SourceSpan;
}

export interface RowShift {
	readonly type: 'shift';
	readonly value: '|' | '<' | '>';
	readonly span: SourceSpan;
}

export type GridSlot<T extends GridType = GridType> = {
	readonly address: GridAddress<T>;
	readonly span: SourceSpan;
	/** Brackets retained, insignificant whitespace removed. */
	readonly spelling: string;
} & (
	| { readonly type: 'hole' }
	| { readonly type: 'cell'; readonly value: string }
);

export type GridCell<T extends GridType = GridType> = Extract<
	GridSlot<T>,
	{ type: 'cell' }
>;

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
