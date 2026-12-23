import type { SourceSpan } from './source-span.js';

export interface ScannedToken extends SourceSpan {
	text: string;
}

export function tokenize(input: string): ScannedToken[] {
	const tokens: ScannedToken[] = [];
	let position = 0;
	while (position < input.length) {
		const char = input[position];
		if (/\s/.test(char)) {
			position++;
			continue;
		}
		if (/[0-9]/.test(char)) {
			let number = '';
			while (position < input.length && /[0-9]/.test(input[position])) {
				number += input[position++];
			}
			tokens.push({
				text: number,
				start: position - number.length,
				end: position,
			});
			continue;
		}
		if (/[a-zA-Z_]/.test(char)) {
			let identifier = '';
			while (
				position < input.length &&
				/[a-zA-Z0-9_]/.test(input[position])
			) {
				identifier += input[position++];
			}
			tokens.push({
				text: identifier,
				start: position - identifier.length,
				end: position,
			});
			continue;
		}
		const start = position++;
		if ((char === '<' || char === '>') && input[position] === '=') {
			position++;
		}
		tokens.push({
			text: input.slice(start, position),
			start,
			end: position,
		});
	}
	position = 0;
	return tokens;
}
