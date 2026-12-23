import type { BinaryOperator, MathExpression } from './ast.js';
import { createLexer, EOF } from './lexer.js';
import {
	between,
	chainLeft,
	chainRight,
	constant,
	labeled,
	map,
	match,
	mismatch,
	oneOf,
	optional,
	sequence,
	type BinaryOp,
	type Parser,
} from './parser-utilities.js';
import type { SourceSpan } from './source-span.js';

function operator(
	token: string,
	op: BinaryOperator
): Parser<BinaryOp<MathExpression>> {
	const build: BinaryOp<MathExpression> = (lhs, rhs) => ({
		type: 'binary',
		op,
		lhs,
		rhs,
		span: { start: lhs.span.start, end: rhs.span.end },
	});
	return map(constant(token), () => build);
}

function leaf(
	description: string,
	pattern: RegExp,
	build: (text: string, span: SourceSpan) => MathExpression
): Parser<MathExpression> {
	return (lexer) => {
		const token = lexer.peek();
		if (token === EOF || !pattern.test(token)) {
			return mismatch(lexer, description);
		}
		const span = lexer.peekSpan();
		return match(build(lexer.consume(), span));
	};
}

const literal = leaf('a number', /^[0-9]+$/, (text, span) => ({
	type: 'literal',
	value: Number(text),
	span,
}));
const variable = leaf(
	'a variable',
	/^[a-zA-Z_][a-zA-Z_0-9]*$/,
	(name, span) => ({
		type: 'variable',
		name,
		span,
	})
);
// Defer the recursive reference to sum until after reading "(".
const parenthesized = between(
	constant('('),
	(lexer) => sum(lexer),
	constant(')')
);
const primary = labeled(
	'a number, a variable, or "("',
	oneOf(literal, variable, parenthesized)
);
const power = chainRight(primary, operator('^', 'pow'));
const product = chainLeft(
	power,
	oneOf(
		operator('*', 'multiply'),
		operator('/', 'divide'),
		operator('%', 'mod')
	)
);
const sum: Parser<MathExpression> = chainLeft(
	product,
	oneOf(operator('+', 'add'), operator('-', 'subtract'))
);
const equalsSuffix = map(
	sequence(operator('=', 'equals'), sum),
	([equals, rhs]) =>
		(lhs: MathExpression) =>
			equals(lhs, rhs)
);
const equation = map(
	sequence(
		sum,
		optional(equalsSuffix, (lhs) => lhs)
	),
	([lhs, finish]) => finish(lhs)
);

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
	const expr = equation(lexer);
	if (!expr.ok) {
		return lexer.expected(expr.expected);
	}
	lexer.expectEnd();
	return expr.value;
}
