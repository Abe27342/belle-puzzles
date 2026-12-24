import { expect, it } from 'vitest';
import type { MathExpression } from '../lib/math-expression/ast.js';
import { parseExpression } from '../lib/math-expression/parser.js';
import { stringifyExpression } from '../lib/math-expression/stringify.js';

// Reformatting can move the tokens, but it must not change the parse tree.
const tree = (expression: MathExpression) =>
	JSON.stringify(expression, (key, value) =>
		key === 'span' ? undefined : value
	);

it.each([
	['((A+B))*C=(D+(E*F))', '(A + B) * C = D + E * F'],
	['(A-B)+C', 'A - B + C'],
	['A-(B-C)', 'A - (B - C)'],
	['A+(B+C)', 'A + (B + C)'],
	['(A/B)%C', 'A / B % C'],
	['A/(B*C)', 'A / (B * C)'],
	['A^(B^C)', 'A ^ B ^ C'],
	['(A^B)^C', '(A ^ B) ^ C'],
	['-(A^B)', '-A ^ B'],
	['(-A)^B', '(-A) ^ B'],
	['A^(-(B^C))', 'A ^ -B ^ C'],
	['-(A*B)<=-(-C)', '-(A * B) <= --C'],
	['A-(-B)', 'A - -B'],
])('prints %s as %s without changing the tree', (source, expected) => {
	const expression = parseExpression(source);
	const printed = stringifyExpression(expression);
	expect(printed).toBe(expected);
	expect(tree(parseExpression(printed))).toBe(tree(expression));
});

it('groups a substituted negative value only when it is the base of a power', () => {
	expect(stringifyExpression(parseExpression('X^2 = 2^X'), () => '-3')).toBe(
		'(-3) ^ 2 = 2 ^ -3'
	);
});
