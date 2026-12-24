import type { Arith, Solver } from 'z3-solver';
import type { ContextExtended } from '../puzzle.js';
import { isComparison, type MathExpression } from './ast.js';
import { fold, type ExpressionHandler } from './fold.js';
import { ParseError } from './parse-error.js';
import { parseExpression } from './parser.js';
import { stringifyExpressionHandler } from './stringify.js';

export const expectedEquation = 'Expected an equation (=, <, >, <=, or >=)';

export function equationLines(source: string) {
	return Array.from(source.matchAll(/[^\r\n]+/g)).filter(([line]) =>
		line.trim()
	);
}

export function parseEquation(line: string): MathExpression {
	const expression = parseExpression(line);
	if (!isComparison(expression)) {
		throw new ParseError(
			line,
			expectedEquation,
			expression.span.start,
			expression.span.end
		);
	}
	return expression;
}

/** Parse each untrimmed line separately, but report all failures against the original document. */
export function readEquations(
	source: string,
	parseLine: (line: string) => MathExpression,
	lines = equationLines(source)
): MathExpression[] {
	if (lines.length === 0) {
		throw new Error('Enter at least one equation.');
	}
	const expressions: MathExpression[] = [];
	const errors: ParseError[] = [];
	for (const { 0: line, index: start } of lines) {
		try {
			expressions.push(parseLine(line));
		} catch (error) {
			if (!(error instanceof ParseError)) {
				throw error;
			}
			errors.push(
				new ParseError(
					source,
					error.reason,
					start + error.start,
					start + error.end
				)
			);
		}
	}
	if (errors.length > 0) {
		throw new AggregateError(
			errors,
			errors.map((error) => error.message).join('\n\n')
		);
	}
	return expressions;
}

export function addEquationConstraints(
	context: ContextExtended<string>,
	solver: Solver<string>,
	expressions: readonly MathExpression[],
	resolveVariable: (name: string) => Arith<string>
): void {
	// A comparison adds a constraint rather than returning an arithmetic term.
	// Don't allow a hand-built AST to use one as an operand of another operation.
	type Term = Arith<string> | void;
	function requireOperand(term: Term): Arith<string> {
		if (!term) {
			throw new Error('Expected arithmetic operands');
		}
		return term;
	}
	const operands =
		(op: (lhs: Arith<string>, rhs: Arith<string>) => Term) =>
		(lhs: Term, rhs: Term) =>
			op(requireOperand(lhs), requireOperand(rhs));
	const handler: ExpressionHandler<Term> = {
		literal: ({ value }) => context.Int.val(value),
		variable: ({ name }) => resolveVariable(name),
		negate: (operand) => requireOperand(operand).neg(),
		add: operands((a, b) => a.add(b)),
		subtract: operands((a, b) => a.sub(b)),
		multiply: operands((a, b) => a.mul(b)),
		divide: operands((a, b) => {
			// Integer division must be exact rather than silently rounded.
			solver.add(b.neq(0), a.mod(b).eq(0));
			return a.div(b);
		}),
		mod: operands((a, b) => {
			solver.add(b.neq(0));
			return a.mod(b);
		}),
		pow: operands((a, b) => a.pow(b)),
		equals: operands((a, b) => solver.add(a.eq(b))),
		lessThan: operands((a, b) => solver.add(a.lt(b))),
		greaterThan: operands((a, b) => solver.add(a.gt(b))),
		lessThanOrEqual: operands((a, b) => solver.add(a.le(b))),
		greaterThanOrEqual: operands((a, b) => solver.add(a.ge(b))),
	};
	for (const expression of expressions) {
		fold(expression, handler);
	}
}

export function renderEquations(
	expressions: readonly MathExpression[],
	variable: (name: string) => string,
	literal: (value: number) => string = String
): string {
	return expressions
		.map((expression) =>
			fold(expression, {
				...stringifyExpressionHandler,
				variable: (node) => variable(node.name),
				literal: (node) => literal(node.value),
			})
		)
		.join('\n');
}
