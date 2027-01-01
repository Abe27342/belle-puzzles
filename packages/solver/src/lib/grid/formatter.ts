import type {
	GridCell,
	GridDocument,
	GridRow,
	GridSlot,
	GridType,
} from './ast.js';

/** Horizontal position in half-cell steps, including any leading holes. */
function rowStart(row: GridRow) {
	const { x, y } = row.slots[0].address;
	return row.shift ? 2 * x + y : 0;
}

/** Replace individual cell nodes by identity, leaving holes and shifts intact. */
export function formatGrid<G extends GridType>(
	document: GridDocument<G>,
	replacements?: ReadonlyMap<GridCell, string>
): string {
	function spelling(slot: GridSlot) {
		const replacement =
			slot.type === 'cell' ? replacements?.get(slot) : undefined;
		const { start, end } = slot.span;
		return (
			replacement ?? document.source.slice(start, end).replace(/\s/g, '')
		);
	}
	const widths: number[] = [];
	let half = 1;
	let min = 0;
	for (const layer of document.layers) {
		for (const row of layer.rows) {
			min = Math.min(min, rowStart(row));
			for (const [column, slot] of row.slots.entries()) {
				const length = spelling(slot).length;
				if (row.shift) {
					// Shifted rows share one pitch so half-cell offsets stay exact.
					half = Math.max(half, Math.floor(length / 2) + 1);
				} else {
					widths[column] = Math.max(widths[column] ?? 1, length);
				}
			}
		}
	}
	function align(value: string, column: number) {
		if (document.gridType === 'hexagonal') {
			return value
				.padStart(half + Math.floor(value.length / 2))
				.padEnd(2 * half);
		}
		const width = widths[column];
		const left = Math.floor((width - value.length) / 2);
		return value.padStart(left + value.length).padEnd(width + 1);
	}
	return document.layers
		.map((layer) => {
			const lines = layer.header
				? [[...layer.header.value].map(align).join('').trimEnd()]
				: [];
			for (const row of layer.rows) {
				const prefix = row.shift
					? ' '.repeat((rowStart(row) - min) * half) +
					  row.shift.value +
					  ' '
					: '';
				lines.push(
					prefix +
						row.slots
							.map((slot, column) =>
								align(spelling(slot), column)
							)
							.join('')
							.trimEnd()
				);
			}
			return lines.join('\n');
		})
		.join('\n\n');
}
