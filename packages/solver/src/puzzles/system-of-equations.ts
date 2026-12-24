import type { Arith, Solver } from 'z3-solver';
import { registerPuzzle } from '../catalog.js';
import type { MathExpression } from '../lib/math-expression/ast.js';
import {
	addEquationConstraints,
	parseEquation,
	readEquations,
	renderEquations,
} from '../lib/math-expression/equations.js';
import { fold, noopHandler } from '../lib/math-expression/fold.js';
import { ParseError } from '../lib/math-expression/parse-error.js';
import type {
	ContextExtended,
	PuzzleDefinition,
	PuzzleModel,
} from '../lib/puzzle.js';
import { createForceGetMap, getOrCreate } from '../lib/utils.js';

export class SystemOfEquationsPuzzle implements PuzzleDefinition<string> {
	static readonly example = `apples + pears = 30
apples = 2 * pears`;

	static {
		registerPuzzle({
			name: 'System of Equations',
			gridFormat: 'plain-text',
			instructions:
				'Enter one equation per line using =, <, >, <=, or >=. Each name is a separate integer variable; different names can have the same value. There are no default bounds. Add inequalities such as x >= -5 to limit the solutions. Use decimal whole-number literals up to 9007199254740991. Powers bind before unary minus: -2^2 is -4, but (-2)^2 is 4. Division must be exact.',
			parser: SystemOfEquationsPuzzle,
		});
	}

	private constructor(readonly expressions: readonly MathExpression[]) {}

	static fromText(source: string): SystemOfEquationsPuzzle {
		const expressions = readEquations(source, (line) => {
			const expression = parseEquation(line);
			fold(expression, {
				...noopHandler,
				literal({ value, span }) {
					if (!Number.isSafeInteger(value)) {
						throw new ParseError(
							line,
							'Integer literal exceeds the safe integer range.',
							span.start,
							span.end
						);
					}
				},
			});
			return expression;
		});
		return new SystemOfEquationsPuzzle(expressions);
	}

	build(
		context: ContextExtended<string>,
		solver: Solver<string>
	): PuzzleModel<string> {
		const { expressions } = this;
		const variables = new Map<string, Arith<string>>();
		addEquationConstraints(context, solver, expressions, (name) =>
			getOrCreate(variables, name, () => context.Int.const(name))
		);
		return {
			keyAssignments: [...variables.values()],
			output: {
				resolve(model) {
					const values = createForceGetMap<string, string>();
					for (const [name, variable] of variables) {
						const value = model.eval(variable, true);
						if (!context.isIntVal(value)) {
							throw new Error(
								`Expected an integer value for ${name}.`
							);
						}
						values.set(name, value.value().toString());
					}
					const assignments = [...values]
						.map(([name, value]) => `${name} = ${value}`)
						.join('\n');
					const equations = renderEquations(expressions, (name) =>
						values.forceGet(name)
					);
					return `Assignments:\n${
						assignments || '(none)'
					}\n\nEquations:\n${equations}`;
				},
			},
			decodeSolution: (_model, text) => text,
		};
	}
}
