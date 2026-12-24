import { MathExpression } from './ast.js';
import { ExpressionHandler, fold } from './fold.js';

// A substituted variable can be negative even when the source was a single name.
const groupNegative = (text: string) =>
	text.startsWith('-') ? `(${text})` : text;

export const stringifyExpressionHandler: ExpressionHandler<string> = {
	literal: (literal) => literal.value.toString(),
	negate: (operand) => `(-${groupNegative(operand)})`,
	add: (lhs, rhs) => `(${lhs} + ${rhs})`,
	subtract: (lhs, rhs) => `(${lhs} - ${rhs})`,
	multiply: (lhs, rhs) => `(${lhs} * ${rhs})`,
	divide: (lhs, rhs) => `(${lhs} / ${rhs})`,
	mod: (lhs, rhs) => `(${lhs} % ${rhs})`,
	pow: (lhs, rhs) => `(${groupNegative(lhs)} ^ ${rhs})`,
	equals: (lhs, rhs) => `(${lhs} = ${rhs})`,
	lessThan: (lhs, rhs) => `(${lhs} < ${rhs})`,
	greaterThan: (lhs, rhs) => `(${lhs} > ${rhs})`,
	lessThanOrEqual: (lhs, rhs) => `(${lhs} <= ${rhs})`,
	greaterThanOrEqual: (lhs, rhs) => `(${lhs} >= ${rhs})`,
	variable: (variable) => variable.name,
};

export function stringifyExpression(expression: MathExpression): string {
	return fold(expression, stringifyExpressionHandler);
}
