import type {
	BinaryOperator,
	Literal,
	MathExpression,
	Variable,
} from './ast.js';

export type OperationHandler<TResult> = Record<
	BinaryOperator,
	(lhs: TResult, rhs: TResult) => TResult
>;

export interface ExpressionHandler<TResult> extends OperationHandler<TResult> {
	literal(literal: Literal): TResult;
	variable(variable: Variable): TResult;
}

export const noopHandler: ExpressionHandler<void> = {
	literal: () => {},
	variable: () => {},
	add: () => {},
	subtract: () => {},
	multiply: () => {},
	divide: () => {},
	mod: () => {},
	pow: () => {},
	equals: () => {},
	lessThan: () => {},
	greaterThan: () => {},
	lessThanOrEqual: () => {},
	greaterThanOrEqual: () => {},
};

export function fold<TResult>(
	node: MathExpression,
	handler: ExpressionHandler<TResult>
): TResult {
	switch (node.type) {
		case 'literal':
			return handler.literal(node);
		case 'variable':
			return handler.variable(node);
		case 'binary':
			const opVisitor = handler[node.op];
			const left = fold(node.lhs, handler);
			const right = fold(node.rhs, handler);
			return opVisitor(left, right);
	}
}
