import { ParseError } from './parse-error.js';
import type { SourceSpan } from './source-span.js';

export const EOF = Symbol('EOF');

export type Token = string;

export interface ScannedToken extends SourceSpan {
	readonly text: string;
}

export interface Lexer {
	peek(): Token | typeof EOF;
	/** Span of the current token, or the insertion point at EOF. */
	peekSpan(): SourceSpan;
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

/** Tokens must use offsets into the original, untrimmed input. */
export function createLexer(
	input: string,
	tokens: readonly ScannedToken[]
): Lexer {
	class LexerImpl implements Lexer {
		#position = 0;
		peek(): Token | typeof EOF {
			return tokens[this.#position]?.text ?? EOF;
		}
		peekSpan(): SourceSpan {
			const token = tokens[this.#position];
			return {
				start: token?.start ?? input.length,
				end: token?.end ?? input.length,
			};
		}
		consume(): Exclude<Token, typeof EOF> {
			const token = tokens[this.#position];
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
			const token = this.peek();
			const found =
				token === EOF ? 'end of input' : JSON.stringify(token);
			const { start, end } = this.peekSpan();
			throw new ParseError(
				input,
				`Expected ${description}; found ${found}.`,
				start,
				end
			);
		}
	}

	return new LexerImpl();
}
