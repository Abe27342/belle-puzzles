import { tokenizeGridRow, type GridToken } from './text-grid.js';
import type {
	LatticeAddress,
	TriangleRepresentative,
} from './lattice-address.js';

export type CellGridType = 'hexagonal' | 'triangular';
export type GridType = 'square' | CellGridType;

export type CellAddress =
	| LatticeAddress
	| LatticeAddress<TriangleRepresentative>;

interface LayoutRow {
	marker: string;
	/** Horizontal offset of the first slot in half-cell steps from the first row. */
	start: number;
	tokens: GridToken[];
}

export interface GridLayout<T extends GridType = GridType> {
	readonly type: T;
	header: string;
	layers: LayoutRow[][];
}

export function tokenLocation(token: GridToken) {
	return `line ${token.line}, column ${token.column}`;
}

/** Validate the layout of blank-line-separated layers without interpreting puzzle clues. */
export function parseGridLayout<T extends GridType>(
	text: string,
	type: T,
	layerCount?: number
): GridLayout<T> {
	const lines = text.split(/\r\n?|\n/);
	const layers: LayoutRow[][] = [];
	let first: ParsedLayer | undefined;
	for (let start = 0; start < lines.length; ) {
		if (!lines[start].trim()) {
			start++;
			continue;
		}
		let end = start + 1;
		while (end < lines.length && lines[end].trim()) {
			end++;
		}
		const layer = parseLayer(
			lines.slice(start, end),
			start + 1,
			type,
			first
		);
		first ??= layer;
		layers.push(layer.rows);
		start = end;
	}
	if (!first) {
		throw new Error('Expected at least one cell.');
	}
	if (layerCount !== undefined && layers.length !== layerCount) {
		throw new Error(
			`Expected ${layerCount} text grids, received ${layers.length}`
		);
	}
	return { type, header: first.header, layers };
}

interface ParsedLayer {
	header: string;
	rows: LayoutRow[];
}

/**
 * A layer is one copy of the board written as a block of nonblank lines.
 * Each copy can supply different clues for the same cells. The first fixes
 * the row lengths, shifts, triangle orientations and holes for all copies.
 * `firstLine` is the one-based line number in the complete puzzle input.
 */
function parseLayer(
	lines: string[],
	firstLine: number,
	type: GridType,
	baseline?: ParsedLayer
): ParsedLayer {
	const rows: LayoutRow[] = [];
	let header = '';
	let occupied = false;
	const location = `line ${firstLine}, column ${lines[0].search(/\S/) + 1}`;
	for (const [index, line] of lines.entries()) {
		const tokens = tokenizeGridRow(line, firstLine + index);
		const rowStart = tokens[0];
		const first = index === 0;
		const error = (message: string, token = tokens[0]) => {
			throw new Error(`${tokenLocation(token)}: ${message}`);
		};
		if (first && type === 'triangular') {
			const candidate = tokens.map((t) => t.spelling).join('');
			for (const [i, token] of tokens.entries()) {
				if (
					!['-', '*'].includes(token.spelling) ||
					candidate[i] === candidate[i - 1]
				) {
					error(
						'Expected an alternating header of "-" and "*".',
						token
					);
				}
			}
			if (baseline && baseline.header !== candidate) {
				error(`Expected header "${baseline.header}".`);
			}
			header = candidate;
			continue;
		}
		let start = 0;
		let marker = '';
		if (type === 'hexagonal') {
			marker = tokens[0].spelling;
			if (first ? marker !== '|' : marker !== '<' && marker !== '>') {
				error(
					first
						? 'Expected "|" before the first row.'
						: 'Expected "<" or ">" before the first hex cell.'
				);
			}
			if (tokens.length === 1) {
				error('Expected at least one cell slot.');
			}
			tokens.shift();
			if (!first) {
				start = rows[rows.length - 1].start + (marker === '<' ? -1 : 1);
			}
		}
		const reference = baseline?.rows[rows.length];
		if (baseline && !reference) {
			error('Unexpected extra row.', rowStart);
		}
		if (reference && marker !== reference.marker) {
			error(`Expected row marker "${reference.marker}".`, rowStart);
		}
		const width =
			reference?.tokens.length ??
			(header.length ||
				(type === 'square' ? rows[0]?.tokens.length : undefined));
		if (width !== undefined && tokens.length !== width) {
			error(`Expected ${width} slots, received ${tokens.length}.`);
		}
		for (const [i, token] of tokens.entries()) {
			const hole = type !== 'square' && token.value === '~';
			if (!hole) {
				occupied = true;
			}
			if (
				reference &&
				type !== 'square' &&
				hole !== (reference.tokens[i].value === '~')
			) {
				error(
					hole ? 'Expected a cell.' : 'Expected a missing cell (~).',
					token
				);
			}
		}
		rows.push({ start, marker, tokens });
	}
	if (!rows.length) {
		throw new Error(
			`${location}: Expected at least one data row after the header.`
		);
	}
	if (baseline && rows.length !== baseline.rows.length) {
		throw new Error(
			`${location}: Expected ${baseline.rows.length} data rows, received ${rows.length}.`
		);
	}
	if (!occupied) {
		throw new Error(`${location}: Expected at least one cell.`);
	}
	return { header, rows };
}

function slotAddress(
	type: GridType,
	header: string,
	start: number,
	c: number,
	y: number
): CellAddress {
	switch (type) {
		case 'square':
			return { x: c, y };
		case 'hexagonal':
			// Each step along the y basis already moves half a cell right.
			return { x: (start - y) / 2 + c, y };
		case 'triangular': {
			// Each translation pairs an up triangle with its right-hand down
			// neighbor. Floor division also pairs slots left of the origin.
			const slot = c + (header[0] === '-' ? 1 : 0) - y;
			return {
				x: Math.floor(slot / 2),
				y,
				representative: { up: slot % 2 === 0 },
			};
		}
	}
}

/** Visit present cells in input order, pairing corresponding tokens across layers. */
export function* layoutCells({ type, header, layers }: GridLayout) {
	for (const [y, row] of layers[0].entries()) {
		for (const [c, token] of row.tokens.entries()) {
			if (type !== 'square' && token.value === '~') {
				continue;
			}
			yield {
				address: slotAddress(type, header, row.start, c, y),
				tokens: layers.map((layer) => layer[y].tokens[c]),
			};
		}
	}
}

/** Replacements are keyed by source token so omitted slots stay in place. */
export function formatGridLayout(
	layout: GridLayout,
	replacements?: ReadonlyMap<GridToken, string>
): string {
	const spelling = (token: GridToken) =>
		replacements?.get(token) ?? token.spelling;
	let longest = 1;
	let min = 0;
	for (const layer of layout.layers) {
		for (const row of layer) {
			min = Math.min(min, row.start);
			for (const token of row.tokens) {
				longest = Math.max(longest, spelling(token).length);
			}
		}
	}
	const half = Math.floor(longest / 2) + 1;
	const align = (value: string) =>
		value.padStart(half + Math.floor(value.length / 2)).padEnd(2 * half);
	return layout.layers
		.map((layer) => {
			const lines = layout.header
				? [[...layout.header].map(align).join('').trimEnd()]
				: [];
			for (const { marker, start, tokens } of layer) {
				const prefix = marker
					? ' '.repeat((start - min) * half) + marker + ' '
					: '';
				lines.push(
					prefix +
						tokens
							.map((token) => align(spelling(token)))
							.join('')
							.trimEnd()
				);
			}
			return lines.join('\n');
		})
		.join('\n\n');
}
