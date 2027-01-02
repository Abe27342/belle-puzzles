import type { ScannedToken } from './lexer.js';
import { ParseError } from './parse-error.js';

export interface InventoryItem {
	readonly text: string;
	error(reason: string): Error;
}

/** Read an optional first-line inventory without shifting the grid's source offsets. */
export function readInventory(
	source: string,
	name: string,
	defaults: readonly string[]
): { grid: string; pieces: InventoryItem[] } {
	const start = source.search(/\S/);
	const prefix = `${name}:`;
	const body = start + prefix.length;
	if (
		start < 0 ||
		source.slice(start, body).toLowerCase() !== prefix.toLowerCase()
	) {
		return {
			grid: source,
			pieces: defaults.map((text) => ({
				text,
				error: (reason) => new Error(reason),
			})),
		};
	}

	const line = source.slice(body).split(/[\r\n]/, 1)[0];
	const pieces = Array.from(line.matchAll(/\S+/g), (match) => {
		const offset = body + match.index;
		const token: ScannedToken = {
			text: match[0],
			start: offset,
			end: offset + match[0].length,
		};
		return {
			text: token.text,
			error: (reason: string) =>
				new ParseError(source, reason, token.start, token.end),
		};
	});
	const end = body + line.length;
	if (!pieces.length) {
		throw new ParseError(source, `Empty ${name} inventory.`, body, body);
	}
	const grid =
		source.slice(0, start) + ' '.repeat(end - start) + source.slice(end);
	return { grid, pieces };
}
