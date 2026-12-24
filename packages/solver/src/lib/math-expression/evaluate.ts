import type { MathExpression } from './ast.js';
import { fold } from './fold.js';

export function evaluate(
	node: MathExpression,
	variables: Record<string, number>
): number {
	return fold(node, {
		literal: (node) => node.value,
		variable: (node) => {
			const result = variables[node.name];
			if (typeof result !== 'number') {
				throw new Error(
					`Variable "${node.name}" is not defined or not a number`
				);
			}
			return result;
		},
		negate: (operand) => -operand,
		add: (lhs, rhs) => lhs + rhs,
		multiply: (lhs, rhs) => lhs * rhs,
		subtract: (lhs, rhs) => lhs - rhs,
		divide: (lhs, rhs) => lhs / rhs,
		mod: (lhs, rhs) => lhs % rhs,
		pow: (lhs, rhs) => Math.pow(lhs, rhs),
		equals: (lhs, rhs) => (lhs === rhs ? 1 : 0),
		lessThan: (lhs, rhs) => (lhs < rhs ? 1 : 0),
		greaterThan: (lhs, rhs) => (lhs > rhs ? 1 : 0),
		lessThanOrEqual: (lhs, rhs) => (lhs <= rhs ? 1 : 0),
		greaterThanOrEqual: (lhs, rhs) => (lhs >= rhs ? 1 : 0),
	});
}
