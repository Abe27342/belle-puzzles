import type { MathExpression } from './ast.js';
import { operatorByName, rhsPrecedence } from './operators.js';

const powerPrecedence = operatorByName.forceGet('pow').precedence;

/**
 * Prints an expression with only the parentheses needed to preserve its parse tree.
 * Each parent supplies the minimum precedence its operand can have without
 * parentheses. For example, `A + (B + C)` needs its parentheses because `+`
 * parses to the left, even though both groupings have the same integer value.
 *
 * This effectively inverts the precedence climbing algorithm used at parse time.
 * @see https://bernsteinbear.com/blog/precedence-printing/ for more exposition on the technique
 * (though it is not exactly alike: it does not preserve the parse tree and opts instead for maximal prettiness)
 */
export function stringifyExpression(
	expression: MathExpression,
	variable: (name: string) => string = (name) => name,
	literal: (value: number) => string = String
): string {
	function print(node: MathExpression, minPrecedence: number): string {
		let text: string;
		let precedence: number;
		switch (node.type) {
			case 'literal':
			case 'variable':
				text =
					node.type === 'literal'
						? literal(node.value)
						: variable(node.name);
				// A substituted negative number binds like prefix minus, not an atom.
				precedence = text.startsWith('-') ? powerPrecedence : Infinity;
				break;
			case 'unary':
				precedence = powerPrecedence;
				text = `-${print(node.operand, precedence)}`;
				break;
			case 'binary': {
				const op = operatorByName.forceGet(node.op);
				precedence = op.precedence;
				// At equal precedence only the associative side may omit parentheses.
				const lhsMin =
					op.associativity === 'left' ? precedence : precedence + 1;
				text = `${print(node.lhs, lhsMin)} ${op.token} ${print(
					node.rhs,
					rhsPrecedence(op)
				)}`;
				break;
			}
		}
		return precedence < minPrecedence ? `(${text})` : text;
	}
	return print(expression, 0);
}
