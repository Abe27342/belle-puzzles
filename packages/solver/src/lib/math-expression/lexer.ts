import { tokenize, type ScannedToken } from './tokenizer.js';
import { ParseError } from './parse-error.js';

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
	/** Report a syntax error at the current token without advancing. */
	expected(description: string): never;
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
			const token = this.#tokens[this.#position];
			if (token === undefined) {
				this.expected('a token');
			}
			this.#position++;
			return token.text;
		}
		match(literal: string) {
			if (this.peek() === literal) {
				this.consume();
				return true;
			}
			return false;
		}
		expect(literal: string) {
			if (this.peek() !== literal) {
				this.expected(JSON.stringify(literal));
			}
			return this.consume();
		}
		expectEnd(): void {
			if (this.peek() !== EOF) {
				this.expected('end of input');
			}
		}

		expected(description: string): never {
			const token = this.#tokens[this.#position];
			const found = token ? JSON.stringify(token.text) : 'end of input';
			throw new ParseError(
				input,
				`Expected ${description}; found ${found}.`,
				token?.start ?? input.length,
				token?.end ?? input.length
			);
		}
	}

	return new LexerImpl(tokens);
}
