import type { SourceSpan } from './source-span.js';

export type MathExpression = Literal | Variable | BinaryExpression;

interface ExpressionNode {
	/** Leaves cover exactly their token; a binary expression covers both operands, including their grouping. */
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
