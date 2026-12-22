import { MathExpression } from './ast.js';
import { createLexer, EOF, peekResultToString } from './lexer.js';

/**
 * Parses mathematical expressions which follow this EBNF grammar:
 *
 * input   = equation EOF
 * equation = sum [ "=" sum ]
 * sum     = product { ("+" | "-") product }
 * product = power   { ("*" | "/" | "%") power }
 * power   = primary [ "^" power ]
 * primary = NUMBER | IDENTIFIER | "(" sum ")"
 *
 * - Numbers with leading zeros are allowed.
 * - Identifiers must start with a letter or underscore and can contain letters, digits, and underscores.
 * See:
 * https://en.wikipedia.org/wiki/Extended_Backus%E2%80%93Naur_form
 */
export function parseExpression(input: string): MathExpression {
	const lexer = createLexer(input);

	function parseInput(): MathExpression {
		const expr = parseEquation();
		lexer.expectEnd();
		return expr;
	}

	function parseEquation(): MathExpression {
		let cur: MathExpression = parseSum();
		if (lexer.match('=')) {
			const rhs = parseSum();
			cur = { type: 'binary', op: 'equals', lhs: cur, rhs };
		}
		return cur;
	}

	function parseSum(): MathExpression {
		let first: MathExpression = parseProduct();
		while (true) {
			if (lexer.match('+')) {
				const rhs = parseProduct();
				first = { type: 'binary', op: 'add', lhs: first, rhs };
			} else if (lexer.match('-')) {
				const rhs = parseProduct();
				first = { type: 'binary', op: 'subtract', lhs: first, rhs };
			} else {
				break;
			}
		}
		return first;
	}

	function parseProduct(): MathExpression {
		let first: MathExpression = parsePower();
		while (true) {
			if (lexer.match('*')) {
				const rhs = parsePower();
				first = { type: 'binary', op: 'multiply', lhs: first, rhs };
			} else if (lexer.match('/')) {
				const rhs = parsePower();
				first = { type: 'binary', op: 'divide', lhs: first, rhs };
			} else if (lexer.match('%')) {
				const rhs = parsePower();
				first = { type: 'binary', op: 'mod', lhs: first, rhs };
			} else {
				break;
			}
		}
		return first;
	}

	function parsePower(): MathExpression {
		const first = parsePrimary();
		if (lexer.match('^')) {
			const exponent = parsePower();
			return { type: 'binary', op: 'pow', lhs: first, rhs: exponent };
		}
		return first;
	}

	function parsePrimary(): MathExpression {
		if (lexer.match('(')) {
			const expr = parseSum();
			lexer.expect(')');
			return expr;
		}
		const token = lexer.consume();
		if (/^[0-9]+$/.test(token)) {
			return { type: 'literal', value: Number(token) };
		}
		if (/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(token)) {
			return { type: 'variable', name: token };
		}
		throw new Error(`Unexpected token: ${peekResultToString(token)}`);
	}

	return parseInput();
}
