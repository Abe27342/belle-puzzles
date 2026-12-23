import type { Solver } from 'z3-solver';
import { registerPuzzle } from '../catalog.js';
import type { MathExpression } from '../lib/math-expression/ast.js';
import { ParseError } from '../lib/math-expression/parse-error.js';
import { parseExpression } from '../lib/math-expression/parser.js';
import type {
	ContextExtended,
	PuzzleDefinition,
	PuzzleModel,
} from '../lib/puzzle.js';

export class VerbalArithmeticPuzzle implements PuzzleDefinition<string> {
	static readonly example = 'SEND + MORE = MONEY';

	static {
		registerPuzzle({
			name: 'Verbal Arithmetic',
			gridFormat: 'plain-text',
			instructions:
				'Enter one arithmetic expression or equation per line. Blank lines are ignored.',
			parser: VerbalArithmeticPuzzle,
		});
	}

	constructor(readonly expressions: readonly MathExpression[]) {
		if (expressions.length === 0) {
			throw new Error('Enter at least one expression.');
		}
	}

	static fromText(source: string): VerbalArithmeticPuzzle {
		const expressions: MathExpression[] = [];
		const errors: ParseError[] = [];
		for (const { 0: line, index: start } of source.matchAll(/[^\r\n]+/g)) {
			if (!line.trim()) {
				continue;
			}
			try {
				expressions.push(parseExpression(line));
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
		return new VerbalArithmeticPuzzle(expressions);
	}

	build(
		_context: ContextExtended<string>,
		_solver: Solver<string>
	): PuzzleModel<string> {
		// TODO: Use this.expressions to build constraints and bind the text output.
		throw new Error(
			'Verbal arithmetic constraints are not implemented yet.'
		);
	}
}
