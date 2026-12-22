import { tokenize, type ScannedToken } from './tokenizer.js';

export const EOF = Symbol('EOF');

export type Token = string;

export interface Lexer {
	peek(): Token | typeof EOF;
	/**
	 * Advances the cursor and returns the next token. Throws on EOF.
	 */
	consume(): Token;
	/**
	 * Consumes the next token if it matches the given literal.
	 * @param literal The literal string to match against the next token.
	 */
	match(literal: Token): boolean;
	/**
	 * Consumes and returns the next token if it matches the given literal.
	 * Throws an error if the next token does not match.
	 * @param literal The literal string to expect as the next token.
	 */
	expect(literal: Token): Token;
	/**
	 * Checks that the lexer has reached the end of input and throws an error if not.
	 */
	expectEnd(): void;
}

export function peekResultToString(token: Token | typeof EOF): string {
	if (token === EOF) {
		return 'EOF';
	}
	return token;
}

export function createLexer(input: string): Lexer {
	const tokens = tokenize(input);

	class LexerImpl implements Lexer {
		readonly #tokens: ScannedToken[];
		#position: number;
		constructor(tokens: ScannedToken[], position = 0) {
			this.#tokens = tokens;
			this.#position = position;
		}
		peek(): Token | typeof EOF {
			return this.#tokens[this.#position]?.text ?? EOF;
		}
		consume(): Exclude<Token, typeof EOF> {
			const token = this.#tokens[this.#position++]?.text;
			if (token === undefined) {
				throw new Error('Unexpected end of input');
			}
			return token;
		}
		match(literal: string) {
			if (this.peek() === literal) {
				this.consume();
				return true;
			}
			return false;
		}
		expect(literal: string) {
			const token = this.peek();
			if (token !== literal) {
				this.#error(
					`Expected token "${peekResultToString(
						literal
					)}", but got "${peekResultToString(token)}"`
				);
			}
			return this.consume();
		}
		expectEnd(): void {
			const token = this.peek();
			if (token !== EOF) {
				this.#error(
					`Expected end of input, but got "${peekResultToString(
						token
					)}"`
				);
			}
		}

		#error(message: string): never {
			const token = this.#tokens[this.#position];
			let row = 0;
			let col = 0;
			const start = token?.start ?? input.length;
			for (let i = 0; i < start; i++) {
				const char = input[i];
				if (char === '\n') {
					row++;
					col = 0;
				} else {
					col++;
				}
			}
			throw new Error(
				`${message}\nAt position ${start} (row ${row}, col ${col})`
			);
		}
	}

	return new LexerImpl(tokens);
}
