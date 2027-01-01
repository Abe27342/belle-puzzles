import type { BoardFace, ParsedBoard } from './grid/board.js';
import { ParseError } from './parsing/parse-error.js';

/** Read numeric clues from the first layer, leaving dots unassigned. */
export function numericGivens(board: ParsedBoard) {
	const givens = new Map<BoardFace, number>();
	for (const [face, [cell]] of board.cells) {
		if (cell.value === '.') {
			continue;
		}
		const value = parseDecimalInteger(cell.value);
		if (value === undefined) {
			throw new ParseError(
				board.document.source,
				`Invalid number ${JSON.stringify(cell.value)}.`,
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
