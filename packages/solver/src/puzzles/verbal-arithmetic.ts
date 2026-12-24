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
import {
	addEquationConstraints,
	equationLines,
	expectedEquation,
	parseEquation,
	readEquations,
	renderEquations,
} from '../lib/math-expression/equations.js';
import type { SourceSpan } from '../lib/math-expression/source-span.js';
import type {
	ContextExtended,
	PuzzleDefinition,
	PuzzleModel,
} from '../lib/puzzle.js';
import { fold, noopHandler } from '../lib/math-expression/fold.js';
import { formatDigit, parseDecimalInteger } from '../lib/puzzle-numbers.js';
import { createForceGetMap } from '../lib/utils.js';

const basePrefix = /^\s*base\s*:\s*/;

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
	if (basePrefix.test(line)) {
		throw new ParseError(
			line,
			'The base declaration must be the last nonblank line.',
			0,
			line.length
		);
	}
	const expression = parseEquation(line);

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
				'Enter one equation per line. Use =, <, >, <=, or >= between two arithmetic expressions. Use letters A-Z or a-z for words. You can negate a whole word or expression, e.g. -AB or -(A + B). Blank lines are ignored. Optionally end with a decimal base declaration, e.g. "base: 12" (default: 10). Numbers use that base. A letter may represent a digit above 9; solutions display it as [10], [11], etc. Brackets are not accepted in input.',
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
			throw new Error('Enter at least one equation.');
		}

		this.#letters = new Set<string>();
		for (const expression of this.expressions) {
			if (!isComparison(expression)) {
				throw new Error(expectedEquation);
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
		const lines = equationLines(source);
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
		const expressions = readEquations(
			source,
			(line) => parseComparison(line, base),
			lines
		);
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
			if (s.length > 1) {
				solver.add(variables.forceGet(s[0]).gt(0));
			}

			let result: Arith<string> = Int.val(0);
			for (const char of s) {
				const digit = variables.forceGet(char);
				result = result.mul(base).add(digit);
			}

			return result;
		}

		addEquationConstraints(
			context,
			solver,
			expressions,
			interpretDigitsAsVariables
		);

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

					const expressionsStr = renderEquations(
						expressions,
						(word) => Array.from(word, digitOf).join(''),
						(value) => formatNumeral(value, base)
					);

					return `Assignments:\n${key}\n\nEquations:\n${expressionsStr}`;
				},
			},
			decodeSolution: (_model, text) => text,
		};
	}
}
