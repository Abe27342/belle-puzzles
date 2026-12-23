import type { SourceSpan } from './source-span.js';

export type MathExpression = Literal | Variable | BinaryExpression;

interface ExpressionNode {
	/**
	 * `source.slice(span.start, span.end)` gives the original text for this node.
	 * In `(A) + B`, the variable's span selects just `A`, while the sum's span
	 * selects the whole `(A) + B`, including the parentheses around its operand.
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

export type BinaryOperator =
	| 'add'
	| 'subtract'
	| 'multiply'
	| 'divide'
	| 'mod'
	| 'pow'
	| 'equals';

export interface BinaryExpression extends ExpressionNode {
	type: 'binary';
	op: BinaryOperator;
	lhs: MathExpression;
	rhs: MathExpression;
}
