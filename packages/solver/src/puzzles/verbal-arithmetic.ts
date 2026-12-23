import type { Arith, Solver } from 'z3-solver';
import { registerPuzzle } from '../catalog.js';
import {
	isComparison,
	type MathExpression,
	type Variable,
} from '../lib/math-expression/ast.js';
import {
	ParseError,
	type ParseDiagnostic,
} from '../lib/math-expression/parse-error.js';
import { parseExpression } from '../lib/math-expression/parser.js';
import type { SourceSpan } from '../lib/math-expression/source-span.js';
import type {
	ContextExtended,
	PuzzleDefinition,
	PuzzleModel,
} from '../lib/puzzle.js';
import { fold, noopHandler } from '../lib/math-expression/fold.js';
import { stringifyExpressionHandler } from '../lib/math-expression/stringify.js';
import { formatDigit, parseDecimalInteger } from '../lib/puzzle-numbers.js';
import { createForceGetMap } from '../lib/utils.js';

const basePrefix = /^\s*base\s*:\s*/;
const expectedComparison = 'Expected a comparison (=, <, >, <=, or >=)';

function isValidBase(base: number): boolean {
	return Number.isSafeInteger(base) && base >= 2;
}

function invalidLetter(variable: Variable): ParseDiagnostic | undefined {
	const match = /[^a-zA-Z]/u.exec(variable.name);
	if (!match) {
		return undefined;
	}
	const start = variable.span.start + match.index;
	return {
		reason: `Invalid character ${JSON.stringify(
			match[0]
		)} in variable name: ${variable.name}`,
		start,
		end: start + match[0].length,
	};
}

function decodeLiteral(
	line: string,
	{ start, end }: SourceSpan,
	base: number
): number {
	let value = 0;
	for (let i = start; i < end; i++) {
		const digit = Number(line[i]);
		if (digit >= base) {
			throw new ParseError(
				line,
				`Digit ${digit} is not valid in base ${base}.`,
				i,
				i + 1
			);
		}
		value = value * base + digit;
		if (!Number.isSafeInteger(value)) {
			throw new ParseError(
				line,
				'Integer literal exceeds the safe integer range.',
				start,
				end
			);
		}
	}
	return value;
}

function parseComparison(line: string, base: number): MathExpression {
	const expression = parseExpression(line);
	if (!isComparison(expression)) {
		throw new ParseError(
			line,
			expectedComparison,
			expression.span.start,
			expression.span.end
		);
	}

	fold(expression, {
		...noopHandler,
		variable(node) {
			const error = invalidLetter(node);
			if (error) {
				throw new ParseError(
					line,
					error.reason,
					error.start,
					error.end
				);
			}
		},
		literal(node) {
			if (base !== 10) {
				node.value = decodeLiteral(line, node.span, base);
			}
		},
	});
	return expression;
}

function formatNumeral(value: number, base: number): string {
	if (base === 10) {
		return String(value);
	}
	const digits: string[] = [];
	do {
		digits.push(formatDigit(value % base));
		value = Math.floor(value / base);
	} while (value > 0);
	return digits.reverse().join('');
}

export class VerbalArithmeticPuzzle implements PuzzleDefinition<string> {
	static readonly example = 'SEND + MORE = MONEY';

	static {
		registerPuzzle({
			name: 'Verbal Arithmetic',
			aliases: [
				'Cryptarithmetic',
				'Alphametics',
				'Cryptarithm',
				'Word Addition',
			],
			gridFormat: 'plain-text',
			instructions:
				'Enter one comparison per line. Use =, <, >, <=, or >= between two arithmetic expressions. Use letters A-Z or a-z for words. Blank lines are ignored. Optionally end with a decimal base declaration, e.g. "base: 12" (default: 10). Numbers use that base. A letter may represent a digit above 9; solutions display it as [10], [11], etc. Brackets are not accepted in input.',
			parser: VerbalArithmeticPuzzle,
		});
	}

	#letters: Set<string>;

	constructor(
		/** For text input, each comparison's spans are relative to its untrimmed line. */
		readonly expressions: readonly MathExpression[],
		readonly base = 10
	) {
		if (!isValidBase(base)) {
			throw new RangeError('Base must be a safe integer of at least 2.');
		}
		if (expressions.length === 0) {
			throw new Error('Enter at least one expression.');
		}

		this.#letters = new Set<string>();
		for (const expression of this.expressions) {
			if (!isComparison(expression)) {
				throw new Error(expectedComparison);
			}
			fold(expression, {
				...noopHandler,
				variable: (variable) => {
					const error = invalidLetter(variable);
					if (error) {
						throw new Error(error.reason);
					}
					for (const char of variable.name) {
						this.#letters.add(char);
					}
				},
			});
		}

		if (this.#letters.size > base) {
			throw new Error(
				`Too many distinct letters. Maximum allowed is ${base}.`
			);
		}
	}

	static fromText(source: string): VerbalArithmeticPuzzle {
		const expressions: MathExpression[] = [];
		const errors: ParseError[] = [];
		const lines = Array.from(source.matchAll(/[^\r\n]+/g)).filter(
			([line]) => line.trim()
		);
		const last = lines.at(-1);
		const prefix = last && basePrefix.exec(last[0]);
		let base = 10;
		if (last && prefix) {
			lines.pop();
			const raw = last[0].slice(prefix[0].length).trimEnd();
			const parsed = parseDecimalInteger(raw);
			if (parsed === undefined || !isValidBase(parsed)) {
				const start = last.index + prefix[0].length;
				throw new ParseError(
					source,
					'Expected a decimal base of at least 2 within the safe integer range.',
					start,
					start + raw.length
				);
			}
			base = parsed;
		}
		for (const { 0: line, index: start } of lines) {
			if (basePrefix.test(line)) {
				errors.push(
					new ParseError(
						source,
						'The base declaration must be the last nonblank line.',
						start,
						start + line.length
					)
				);
				continue;
			}
			try {
				expressions.push(parseComparison(line, base));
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
		return new VerbalArithmeticPuzzle(expressions, base);
	}

	build(
		context: ContextExtended<string>,
		solver: Solver<string>
	): PuzzleModel<string> {
		const { Distinct, Int } = context;
		const { base, expressions } = this;
		const variables = context.ints(this.#letters, {
			min: 0,
			max: base - 1,
		});

		if (this.#letters.size > 1) {
			solver.add(Distinct(...variables.values()));
		}

		function interpretDigitsAsVariables(s: string): Arith<string> {
			if (s.length === 0) {
				throw new Error('Expected non-empty string');
			}

			let result: Arith<string> = Int.val(0);
			for (const char of s) {
				const digit = variables.forceGet(char);
				result = result.mul(base).add(digit);
			}

			return result;
		}

		for (const expression of this.expressions) {
			// Parsed comparisons are top-level only; reject nested comparisons in hand-built ASTs too.
			type Ret = Arith<string> | void;
			const arithify =
				(
					cb: (
						lhs: Arith<string>,
						rhs: Arith<string>
					) => Arith<string> | void
				) =>
				(lhs: Ret, rhs: Ret) => {
					if (lhs === undefined || rhs === undefined) {
						throw new Error('Expected arithmetic operands');
					}
					return cb(lhs as Arith<string>, rhs as Arith<string>);
				};

			fold<Ret>(expression, {
				literal: (literal) => Int.val(literal.value),
				add: arithify((lhs, rhs) => lhs.add(rhs)),
				subtract: arithify((lhs, rhs) => lhs.sub(rhs)),
				multiply: arithify((lhs, rhs) => lhs.mul(rhs)),
				divide: arithify((lhs, rhs) => {
					// z3 div performs integer division and rounds down, making
					// this additional constraint necessary.
					solver.add(lhs.mod(rhs).eq(0));
					solver.add(rhs.neq(0));
					return lhs.div(rhs);
				}),
				mod: arithify((lhs, rhs) => {
					solver.add(rhs.neq(0));
					return lhs.mod(rhs);
				}),
				pow: arithify((lhs, rhs) => lhs.pow(rhs)),
				equals: arithify((lhs, rhs) => solver.add(lhs.eq(rhs))),
				lessThan: arithify((lhs, rhs) => solver.add(lhs.lt(rhs))),
				greaterThan: arithify((lhs, rhs) => solver.add(lhs.gt(rhs))),
				lessThanOrEqual: arithify((lhs, rhs) =>
					solver.add(lhs.le(rhs))
				),
				greaterThanOrEqual: arithify((lhs, rhs) =>
					solver.add(lhs.ge(rhs))
				),
				variable: (variable) => {
					if (variable.name.length > 1) {
						// No leading zeros.
						solver.add(variables.forceGet(variable.name[0]).gt(0));
					}
					return interpretDigitsAsVariables(variable.name);
				},
			});
		}

		return {
			keyAssignments: [...variables.values()],
			output: {
				resolve(model) {
					const digits = createForceGetMap<string, number>();
					for (const [letter, variable] of variables) {
						digits.set(
							letter,
							Number(model.eval(variable, true).toString())
						);
					}
					const digitOf = (letter: string) =>
						formatDigit(digits.forceGet(letter));
					const key = [...digits]
						.sort(([, a], [, b]) => a - b)
						.map(
							([letter, digit]) =>
								`${letter} = ${formatDigit(digit)}`
						)
						.join('\n');

					const expressionsStr = expressions
						.map((exp) =>
							fold(exp, {
								...stringifyExpressionHandler,
								literal: (literal) =>
									formatNumeral(literal.value, base),
								variable: (v) =>
									Array.from(v.name, digitOf).join(''),
							})
						)
						.join('\n');

					const heading = expressions.every(
						(exp) => exp.type === 'binary' && exp.op === 'equals'
					)
						? 'Equations'
						: 'Comparisons';
					return `Assignments:\n${key}\n\n${heading}:\n${expressionsStr}`;
				},
			},
			decodeSolution: (_model, text) => text,
		};
	}
}
