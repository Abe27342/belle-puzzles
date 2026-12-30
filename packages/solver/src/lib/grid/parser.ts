import { createLexer, EOF, type Lexer } from '../parsing/lexer.js';
import { ParseError } from '../parsing/parse-error.js';
import type { SourceSpan } from '../parsing/source-span.js';
import type {
	GridAddress,
	GridDocument,
	GridHeader,
	GridLayer,
	GridRow,
	GridSlot,
	GridType,
	RowShift,
} from './ast.js';
import { clueValue, tokenizeGrid } from './tokenizer.js';

/** Parse and validate the geometry without interpreting puzzle-specific clues. */
export function parseGrid<T extends GridType>(
	source: string,
	gridType: T,
	layerCount?: number
): GridDocument<T>;
export function parseGrid(
	source: string,
	gridType: GridType,
	layerCount?: number
): GridDocument {
	function document<T extends GridType>(
		geometry: T,
		addressOf: AddressOf<T>
	) {
		const lexer = createLexer(source, tokenizeGrid(source));
		return {
			type: 'grid' as const,
			gridType: geometry,
			span: { start: 0, end: source.length },
			layers: parseLayers(source, lexer, geometry, layerCount, addressOf),
		};
	}
	switch (gridType) {
		case 'square':
			return document(gridType, (x, y) => ({ x, y }));
		case 'hexagonal':
			// The y basis already moves half a cell right. Only left shifts change x.
			return document(gridType, (c, y, offset) => ({ x: c + offset, y }));
		case 'triangular':
			return document(gridType, (c, y, offset) => {
				// Floor division pairs an up triangle with its right neighbor even left of the origin.
				const slot = c + offset - y;
				return {
					x: Math.floor(slot / 2),
					y,
					representative: { up: slot % 2 === 0 },
				};
			});
	}
}

type AddressOf<T extends GridType> = (
	column: number,
	row: number,
	offset: number
) => GridAddress<T>;

function parseLayers<T extends GridType>(
	source: string,
	lexer: Lexer,
	gridType: T,
	count: number | undefined,
	addressOf: AddressOf<T>
) {
	const layers: GridLayer<T>[] = [];
	while (lexer.peek() !== EOF) {
		if (!lexer.match('\n')) {
			const layer = parseLayer(source, lexer, gridType, addressOf);
			if (layers.length) {
				validateGeometry(source, layers[0], layer);
			}
			layers.push(layer);
		}
	}
	if (!layers.length) {
		lexer.expected('at least one cell');
	}
	if (count !== undefined && layers.length !== count) {
		const { start, end } = layers[count]?.span ?? lexer.peekSpan();
		throw new ParseError(
			source,
			`Expected ${count} text grids, received ${layers.length}.`,
			start,
			end
		);
	}
	return layers;
}

function atRowEnd(lexer: Lexer) {
	return lexer.peek() === EOF || lexer.peek() === '\n';
}

function parseHeader(lexer: Lexer): GridHeader {
	const { start } = lexer.peekSpan();
	let end = start;
	let value = '';
	while (!atRowEnd(lexer)) {
		const next = lexer.peek();
		if ((next !== '*' && next !== '-') || value.endsWith(next)) {
			lexer.expected('an alternating header of "-" and "*"');
		}
		end = lexer.peekSpan().end;
		value += lexer.consume();
	}
	lexer.match('\n');
	return { type: 'header', value, span: { start, end } };
}

function parseShift(lexer: Lexer, first: boolean): RowShift {
	const span = lexer.peekSpan();
	if (first) {
		lexer.expect('|');
		return { type: 'shift', value: '|', span };
	}
	const value = lexer.peek();
	if (value !== '<' && value !== '>') {
		lexer.expected('"<" or ">" before the first hex cell');
	}
	lexer.consume();
	return { type: 'shift', value, span };
}

/**
 * A layer is a copy of the board written as a block of nonblank lines.
 * Copies may supply different clues but must describe the same geometry.
 */
function parseLayer<T extends GridType>(
	source: string,
	lexer: Lexer,
	gridType: T,
	addressOf: AddressOf<T>
): GridLayer<T> {
	const first = lexer.peekSpan();
	const header = gridType === 'triangular' ? parseHeader(lexer) : undefined;
	let offset = header?.value[0] === '-' ? 1 : 0;
	const rows: GridRow<T>[] = [];
	while (!atRowEnd(lexer)) {
		const { start } = lexer.peekSpan();
		const shift =
			gridType === 'hexagonal'
				? parseShift(lexer, !rows.length)
				: undefined;
		if (shift?.value === '<') {
			offset--;
		}
		const slots: GridSlot<T>[] = [];
		while (!atRowEnd(lexer)) {
			const span = lexer.peekSpan();
			const spelling = lexer.consume();
			const value = clueValue(spelling);
			const address = addressOf(slots.length, rows.length, offset);
			slots.push(
				gridType !== 'square' && value === '~'
					? { type: 'hole', address, span, spelling }
					: { type: 'cell', value, address, span, spelling }
			);
		}
		if (!slots.length) {
			lexer.expected('at least one cell slot');
		}
		const end = slots[slots.length - 1].span.end;
		const width =
			header?.value.length ??
			(gridType === 'square' ? rows[0]?.slots.length : undefined);
		if (width !== undefined && slots.length !== width) {
			throw new ParseError(
				source,
				`Expected ${width} slots, received ${slots.length}.`,
				start,
				end
			);
		}
		rows.push({ type: 'row', shift, slots, span: { start, end } });
		lexer.match('\n');
	}
	if (!rows.length) {
		throw new ParseError(
			source,
			'Expected at least one data row after the header.',
			first.start,
			first.end
		);
	}
	if (!rows.some((row) => row.slots.some((slot) => slot.type === 'cell'))) {
		throw new ParseError(
			source,
			'Expected at least one cell.',
			first.start,
			first.end
		);
	}
	return {
		type: 'layer',
		header,
		rows,
		span: { start: first.start, end: rows[rows.length - 1].span.end },
	};
}

function validateGeometry(
	source: string,
	baseline: GridLayer,
	layer: GridLayer
) {
	function error({ start, end }: SourceSpan, reason: string): never {
		throw new ParseError(source, reason, start, end);
	}
	if (layer.header?.value !== baseline.header?.value) {
		error(
			layer.header?.span ?? layer.span,
			`Expected header "${baseline.header?.value}".`
		);
	}
	for (const [y, row] of layer.rows.entries()) {
		const reference = baseline.rows[y];
		if (!reference) {
			error(row.span, 'Unexpected extra row.');
		}
		if (row.shift?.value !== reference.shift?.value) {
			error(
				row.shift?.span ?? row.span,
				`Expected row marker "${reference.shift?.value}".`
			);
		}
		if (row.slots.length !== reference.slots.length) {
			error(
				row.span,
				`Expected ${reference.slots.length} slots, received ${row.slots.length}.`
			);
		}
		for (const [x, slot] of row.slots.entries()) {
			if (slot.type !== reference.slots[x].type) {
				error(
					slot.span,
					slot.type === 'hole'
						? 'Expected a cell.'
						: 'Expected a missing cell (~).'
				);
			}
		}
	}
	if (layer.rows.length !== baseline.rows.length) {
		error(
			layer.span,
			`Expected ${baseline.rows.length} data rows, received ${layer.rows.length}.`
		);
	}
}
