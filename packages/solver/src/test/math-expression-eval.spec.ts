import { describe, expect, it } from 'vitest';
import { evaluate } from '../lib/math-expression/evaluate.js';
import { parseExpression } from '../lib/math-expression/parser.js';

describe('evaluating math expressions from text', () => {
	it.each([
		['0042', 42],
		['2 + 3 * 4', 14],
		['(2 + 3) * 4', 20],
		['10 - 6 - 5', -1],
		['20 / 4 / 2', 2.5],
		['17 % 5 * 3', 6],
		['2 * 3 ^ 2', 18],
		['2 ^ 3 ^ 2', 512],
		['-2^2', -4],
		['(-2)^2', 4],
		['2^-3', 0.125],
		['(2 ^ 3) ^ 2', 64],
		['3 ^ 2 + 4 ^ 2 = 5 ^ 2', 1],
		['2 + 3 * 4 = 20', 0],
		['2 < 3', 1],
		['2 < 2', 0],
		['3 > 2', 1],
		['2 > 2', 0],
		['2 <= 2', 1],
		['3 <= 2', 0],
		['2 >= 2', 1],
		['2 >= 3', 0],
		['2^3*5+1', 41],
	] as const)('%s => %s', (expression, expected) => {
		expect(evaluate(parseExpression(expression), {})).toBe(expected);
	});

	it.each([
		['X * (X + 1)', { X: 4 }, 20],
		['X--X', { X: 4 }, 8],
		['X * -(X + 1)', { X: 4 }, -20],
		['X + Y = Y', { X: 0, Y: 7 }, 1],
		['SEND + MORE = MONEY', { SEND: 9567, MORE: 1085, MONEY: 10652 }, 1],
		['SEND + MORE = MONEY', { SEND: 9567, MORE: 1085, MONEY: 10653 }, 0],
	] as const)('%s with %j => %s', (expression, variables, expected) => {
		expect(evaluate(parseExpression(expression), variables)).toBe(expected);
	});

	it('reports a missing variable by name', () => {
		expect(() => evaluate(parseExpression('X + Y'), { X: 3 })).toThrow(
			'Variable "Y" is not defined or not a number'
		);
	});
});
