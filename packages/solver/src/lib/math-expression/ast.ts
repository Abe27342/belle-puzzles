import type { SourceSpan } from './source-span.js';

export type MathExpression =
	| Literal
	| Variable
	| UnaryExpression
	| BinaryExpression;

interface ExpressionNode {
	/**
	 * A leaf's span selects its token: in `(A)`, it selects just `A`.
	 * A unary expression starts at its sign; a binary expression starts at its
	 * left operand. Both end at their last operand's end, so the selected text
	 * need not have balanced parentheses.
	 *
	 * @remarks
	 * Verbal arithmetic uses a variable's start offset to underline just the `0`
	 * in `M0RE`. For a literal like `0011`, it can read the original digits as
	 * binary (value 3) instead of relying on the parser's decimal value (11).
	 */
	readonly span: SourceSpan;
}

export interface Literal extends ExpressionNode {
	type: 'literal';
	value: number;
}

export interface Variable extends ExpressionNode {
	type: 'variable';
	name: string;
}

export interface UnaryExpression extends ExpressionNode {
	type: 'unary';
	op: 'negate';
	operand: MathExpression;
}

export const comparisonOperators = [
	['=', 'equals'],
	['<', 'lessThan'],
	['>', 'greaterThan'],
	['<=', 'lessThanOrEqual'],
	['>=', 'greaterThanOrEqual'],
] as const;

export type ComparisonOperator = (typeof comparisonOperators)[number][1];
export type ArithmeticOperator =
	| 'add'
	| 'subtract'
	| 'multiply'
	| 'divide'
	| 'mod'
	| 'pow';
export type BinaryOperator = ArithmeticOperator | ComparisonOperator;

export function isComparison(expression: MathExpression): boolean {
	return (
		expression.type === 'binary' &&
		comparisonOperators.some(([, op]) => expression.op === op)
	);
}

export interface BinaryExpression extends ExpressionNode {
	type: 'binary';
	op: BinaryOperator;
	lhs: MathExpression;
	rhs: MathExpression;
}
