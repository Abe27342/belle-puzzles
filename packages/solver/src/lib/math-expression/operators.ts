import { createForceGetMap } from '../utils.js';

const operators = [
	{ op: 'add', token: '+', precedence: 1, associativity: 'left' },
	{ op: 'subtract', token: '-', precedence: 1, associativity: 'left' },
	{ op: 'multiply', token: '*', precedence: 2, associativity: 'left' },
	{ op: 'divide', token: '/', precedence: 2, associativity: 'left' },
	{ op: 'mod', token: '%', precedence: 2, associativity: 'left' },
	{ op: 'pow', token: '^', precedence: 3, associativity: 'right' },
	{ op: 'equals', token: '=', precedence: 0, associativity: 'none' },
	{ op: 'lessThan', token: '<', precedence: 0, associativity: 'none' },
	{ op: 'greaterThan', token: '>', precedence: 0, associativity: 'none' },
	{
		op: 'lessThanOrEqual',
		token: '<=',
		precedence: 0,
		associativity: 'none',
	},
	{
		op: 'greaterThanOrEqual',
		token: '>=',
		precedence: 0,
		associativity: 'none',
	},
] as const;

type Operator = (typeof operators)[number];
export type BinaryOperator = Operator['op'];
export const operatorByName = createForceGetMap<BinaryOperator, Operator>(
	operators.map((operator) => [operator.op, operator])
);
export const operatorByToken = new Map<string, Operator>(
	operators.map((operator) => [operator.token, operator])
);

export function rhsPrecedence({ precedence, associativity }: Operator): number {
	return associativity === 'right' ? precedence : precedence + 1;
}
