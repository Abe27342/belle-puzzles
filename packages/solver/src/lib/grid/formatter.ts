import type { GridCell, GridDocument, GridRow, GridSlot } from './ast.js';

/** Horizontal position in half-cell steps, including any leading holes. */
function rowStart(row: GridRow) {
	const { x, y } = row.slots[0].address;
	return row.shift ? 2 * x + y : 0;
}

/** Replace individual cell nodes by identity, leaving holes and shifts intact. */
export function formatGrid(
	document: GridDocument,
	replacements?: ReadonlyMap<GridCell, string>
): string {
	const spelling = (slot: GridSlot) =>
		slot.type === 'cell'
			? replacements?.get(slot) ?? slot.spelling
			: slot.spelling;
	let longest = 1;
	let min = 0;
	for (const layer of document.layers) {
		for (const row of layer.rows) {
			min = Math.min(min, rowStart(row));
			for (const slot of row.slots) {
				longest = Math.max(longest, spelling(slot).length);
			}
		}
	}
	const half = Math.floor(longest / 2) + 1;
	const align = (value: string) =>
		value.padStart(half + Math.floor(value.length / 2)).padEnd(2 * half);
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
							.map((slot) => align(spelling(slot)))
							.join('')
							.trimEnd()
				);
			}
			return lines.join('\n');
		})
		.join('\n\n');
}
