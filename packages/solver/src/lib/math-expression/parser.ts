import { BinaryOperator, MathExpression } from './ast.js';
import { createLexer, EOF, type Lexer } from './lexer.js';

/**
 * Represents a chain of operands separated by operators.
 * E.g. "a+b-c+d" puts operands ["a", "b", "c", "d"] and operators ["+", "-", "+"].
 */
interface Chain<T> {
	operands: T[];
	operators: string[];
}

function parseChain<T>(
	lexer: Lexer,
	parseOperand: () => T,
	operators: readonly string[]
): Chain<T> {
	const operands: T[] = [];
	const outputOperators: string[] = [];
	operands.push(parseOperand());
	let matched = true;
	while (matched) {
		matched = false;
		for (const op of operators) {
			if (lexer.match(op)) {
				outputOperators.push(op);
				operands.push(parseOperand());
				matched = true;
				break;
			}
		}
	}
	return { operands, operators: outputOperators };
}

function foldLeft<T>(
	{ operands, operators }: Chain<T>,
	combine: (lhs: T, op: string, rhs: T) => T
): T {
	return operators.reduce(
		(acc, op, i) => combine(acc, op, operands[i + 1]),
		operands[0]
	);
}

function foldRight<T>(
	{ operands, operators }: Chain<T>,
	combine: (lhs: T, op: string, rhs: T) => T
): T {
	return operators.reduceRight(
		(acc, op, i) => combine(operands[i], op, acc),
		operands[operands.length - 1]
	);
}

const binaryOperationsMap: Record<string, BinaryOperator> = {
	'+': 'add',
	'-': 'subtract',
	'*': 'multiply',
	'/': 'divide',
	'%': 'mod',
	'^': 'pow',
	'=': 'equals',
};

function getBinaryOperator(op: string): BinaryOperator {
	const result = binaryOperationsMap[op];
	if (!result) {
		throw new Error(`Unknown operator: ${op}`);
	}
	return result;
}

/**
 * Parses mathematical expressions which follow this EBNF grammar:
 *
 * input   = equation EOF
 * equation = sum [ "=" sum ]
 * sum     = product { ("+" | "-") product }
 * product = power   { ("*" | "/" | "%") power }
 * power   = primary { "^" power }
 * primary = NUMBER | IDENTIFIER | "(" sum ")"
 *
 * - Numbers with leading zeros are allowed.
 * - Identifiers must start with a letter or underscore and can contain letters, digits, and underscores.
 * See:
 * https://en.wikipedia.org/wiki/Extended_Backus%E2%80%93Naur_form
 *
 * @throws ParseError on invalid input, with the offending source span.
 */
export function parseExpression(input: string): MathExpression {
	const lexer = createLexer(input);

	function parseInput(): MathExpression {
		const expr = parseEquation();
		lexer.expectEnd();
		return expr;
	}

	function parseEquation(): MathExpression {
		const lhs = parseSum();
		if (lexer.match('=')) {
			return toBinaryExpression(lhs, '=', parseSum());
		}
		return lhs;
	}

	// Common conversion of binary operations to MathExpression objects, to be used
	// in foldLeft and foldRight.
	function toBinaryExpression(
		lhs: MathExpression,
		op: string,
		rhs: MathExpression
	): MathExpression {
		return {
			type: 'binary',
			op: getBinaryOperator(op),
			lhs,
			rhs,
			span: { start: lhs.span.start, end: rhs.span.end },
		};
	}

	function parseSum(): MathExpression {
		return foldLeft(
			parseChain(lexer, parseProduct, ['+', '-']),
			toBinaryExpression
		);
	}

	function parseProduct(): MathExpression {
		return foldLeft(
			parseChain(lexer, parsePower, ['*', '/', '%']),
			toBinaryExpression
		);
	}

	function parsePower(): MathExpression {
		// foldRight as exponentiation is right-associative.
		return foldRight(
			parseChain(lexer, parsePrimary, ['^']),
			toBinaryExpression
		);
	}

	function parsePrimary(): MathExpression {
		if (lexer.match('(')) {
			const expression = parseSum();
			lexer.expect(')');
			return expression;
		}
		const token = lexer.peek();
		if (token !== EOF) {
			const span = lexer.peekSpan();
			if (/^[0-9]+$/.test(token)) {
				return {
					type: 'literal',
					value: Number(lexer.consume()),
					span,
				};
			}
			if (/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(token)) {
				return { type: 'variable', name: lexer.consume(), span };
			}
		}
		return lexer.expected('a number, a variable, or "("');
	}

	return parseInput();
}
