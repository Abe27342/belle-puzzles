import type { BinaryOperator, MathExpression } from './ast.js';
import { createLexer, EOF, type Lexer } from './lexer.js';

interface InfixOperator {
	op: Exclude<BinaryOperator, 'equals'>;
	precedence: number;
	associativity: 'left' | 'right';
}

const arithmeticOperators = new Map<string, InfixOperator>([
	['+', { op: 'add', precedence: 1, associativity: 'left' }],
	['-', { op: 'subtract', precedence: 1, associativity: 'left' }],
	['*', { op: 'multiply', precedence: 2, associativity: 'left' }],
	['/', { op: 'divide', precedence: 2, associativity: 'left' }],
	['%', { op: 'mod', precedence: 2, associativity: 'left' }],
	['^', { op: 'pow', precedence: 3, associativity: 'right' }],
]);

function binary(
	op: BinaryOperator,
	lhs: MathExpression,
	rhs: MathExpression
): MathExpression {
	return {
		type: 'binary',
		op,
		lhs,
		rhs,
		span: { start: lhs.span.start, end: rhs.span.end },
	};
}

function readPrimary(lexer: Lexer): MathExpression {
	if (lexer.match('(')) {
		const expression = arithmetic(lexer);
		lexer.expect(')');
		return expression;
	}
	const token = lexer.peek();
	if (token !== EOF) {
		const span = lexer.peekSpan();
		if (/^[0-9]+$/.test(token)) {
			return { type: 'literal', value: Number(lexer.consume()), span };
		}
		if (/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(token)) {
			return { type: 'variable', name: lexer.consume(), span };
		}
	}
	return lexer.expected('a number, a variable, or "("');
}

/**
 * Parses a chain of arithmetic operations using a standard precedence climbing algorithm.
 * See https://eli.thegreenplace.net/2012/08/02/parsing-expressions-by-precedence-climbing
 * for a good exposition.
 */
function arithmetic(lexer: Lexer, minPrecedence = 0): MathExpression {
	let lhs = readPrimary(lexer);
	for (;;) {
		const token = lexer.peek();
		const operator =
			token === EOF ? undefined : arithmeticOperators.get(token);
		if (!operator || operator.precedence < minPrecedence) {
			return lhs;
		}
		lexer.consume();
		// In A^B^C the second ^ belongs to the RHS; in A-B-C the second - stays in this loop.
		const rhsMin =
			operator.associativity === 'left'
				? operator.precedence + 1
				: operator.precedence;
		const rhs = arithmetic(lexer, rhsMin);
		lhs = binary(operator.op, lhs, rhs);
	}
}

/**
 * Parses mathematical expressions which follow this EBNF grammar:
 *
 * input   = equation EOF
 * equation = arithmetic [ "=" arithmetic ]
 * arithmetic = primary { operator primary }
 * primary = NUMBER | IDENTIFIER | "(" arithmetic ")"
 *
 * The arithmeticOperators table defines the operators, their precedence, and their associativity.
 * - Numbers with leading zeros are allowed.
 * - Identifiers must start with a letter or underscore and can contain letters, digits, and underscores.
 * See:
 * https://en.wikipedia.org/wiki/Extended_Backus%E2%80%93Naur_form
 *
 * @throws ParseError on invalid input, with the offending source span.
 */
export function parseExpression(input: string): MathExpression {
	const lexer = createLexer(input);
	const lhs = arithmetic(lexer);
	const expression = lexer.match('=')
		? binary('equals', lhs, arithmetic(lexer))
		: lhs;
	lexer.expectEnd();
	return expression;
}
