import { createLexer as createCursor, type Lexer } from '../parsing/lexer.js';
import { tokenize } from './tokenizer.js';

export { EOF, type Lexer } from '../parsing/lexer.js';

export function createLexer(input: string): Lexer {
	return createCursor(input, tokenize(input));
}
