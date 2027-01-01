import type { GridType } from './grid/ast.js';
import type { BoardFace, ParsedBoard } from './grid/board.js';
import { ParseError } from './parsing/parse-error.js';

export function clueError<G extends GridType>(
	board: ParsedBoard<G>,
	face: BoardFace<G>,
	reason: string,
	layer = 0
) {
	const { start, end } = board.cells.get(face)![layer].span;
	return new ParseError(board.document.source, reason, start, end);
}

/** Read numeric clues from one layer, leaving dots unassigned. */
export function numericGivens<G extends GridType>(
	board: ParsedBoard<G>,
	layer = 0
) {
	const givens = new Map<BoardFace<G>, number>();
	for (const [face, slots] of board.cells) {
		const cell = slots[layer];
		if (cell.value === '.') {
			continue;
		}
		const value = parseDecimalInteger(cell.value);
		if (value === undefined) {
			throw new ParseError(
				board.document.source,
				`Invalid number${
					board.gridType === 'square'
						? ` at ${face.address.x},${face.address.y}:`
						: ''
				} ${JSON.stringify(cell.value)}.`,
				cell.span.start,
				cell.span.end
			);
		}
		givens.set(face, value);
	}
	return givens;
}

export function parseDecimalInteger(text: string): number | undefined {
	const value = Number(text);
	return /^[0-9]+$/.test(text) && Number.isSafeInteger(value)
		? value
		: undefined;
}

/** Render a single grid value or positional digit, not a whole numeral. */
export function formatDigit(value: number): string {
	return value >= 10 ? `[${value}]` : String(value);
}
