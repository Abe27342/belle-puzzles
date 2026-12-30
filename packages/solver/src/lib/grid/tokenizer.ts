import type { ScannedToken } from '../parsing/lexer.js';
import { ParseError } from '../parsing/parse-error.js';

const pairs: Record<string, string> = { '{': '}', '(': ')', '[': ']' };

export function clueValue(spelling: string) {
	return spelling.length === 1 ? spelling : spelling.slice(1, -1);
}

/** Keep line breaks significant, even between otherwise empty rows. */
export function tokenizeGrid(source: string): ScannedToken[] {
	const tokens: ScannedToken[] = [];
	for (let start = 0; start < source.length; ) {
		const char = source[start];
		let end = start + 1;
		let text = char;
		if (char === '\r') {
			text = '\n';
			if (source[end] === '\n') {
				end++;
			}
		} else if (pairs[char]) {
			while (end < source.length && !/[{}()[\]\r\n]/.test(source[end])) {
				end++;
			}
			text = source.slice(start, end + 1).replace(/\s/g, '');
			if (source[end] !== pairs[char] || text.length === 2) {
				throw new ParseError(
					source,
					'Invalid bracketed clue',
					start,
					start + 1
				);
			}
			end++;
		} else if (/[})\]]/.test(char)) {
			throw new ParseError(
				source,
				'Unexpected closing bracket',
				start,
				end
			);
		} else if (char !== '\n' && /\s/.test(char)) {
			start++;
			continue;
		}
		tokens.push({ text, start, end });
		start = end;
	}
	return tokens;
}
