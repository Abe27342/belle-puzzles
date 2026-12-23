import { MathExpression } from './ast.js';
import { ExpressionHandler, fold } from './fold.js';

export const stringifyExpressionHandler: ExpressionHandler<string> = {
	literal: (literal) => literal.value.toString(),
	add: (lhs, rhs) => `(${lhs} + ${rhs})`,
	subtract: (lhs, rhs) => `(${lhs} - ${rhs})`,
	multiply: (lhs, rhs) => `(${lhs} * ${rhs})`,
	divide: (lhs, rhs) => `(${lhs} / ${rhs})`,
	mod: (lhs, rhs) => `(${lhs} % ${rhs})`,
	pow: (lhs, rhs) => `(${lhs} ^ ${rhs})`,
	equals: (lhs, rhs) => `(${lhs} = ${rhs})`,
	variable: (variable) => variable.name,
};

export function stringifyExpression(expression: MathExpression): string {
	return fold(expression, stringifyExpressionHandler);
}
