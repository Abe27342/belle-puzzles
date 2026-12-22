export type MathExpression = Literal | Variable | BinaryExpression;

export interface Literal {
	type: 'literal';
	value: number;
}

export interface Variable {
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

export interface BinaryExpression {
	type: 'binary';
	op: BinaryOperator;
	lhs: MathExpression;
	rhs: MathExpression;
}
