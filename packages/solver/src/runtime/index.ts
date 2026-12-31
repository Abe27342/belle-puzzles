import type { Expr, Model, Solver } from 'z3-solver';
import { SolverRenderError } from '../lib/puzzle.js';
import type {
	ContextExtended,
	PuzzleDefinition,
	PuzzleModel,
	SolveResult,
} from '../lib/puzzle.js';
import { z3 } from './z3.js';
import { createConstraintExtensions } from '../lib/constraint-utils.js';

export { shutdownSolverRuntime, z3 } from './z3.js';

/**
 * Builds a puzzle once and allows enumeration of unique solutions to the puzzle.
 */
export class SolverSession<TSolution> {
	readonly #context: ContextExtended<string>;
	readonly #solver: Solver<string>;
	readonly #puzzle: PuzzleModel<TSolution>;
	readonly #keys: readonly Expr<string>[];
	#previous: Expr<string>[] | undefined;
	#terminal: 'unsat' | 'unknown' | undefined;
	#running = false;

	constructor(puzzle: PuzzleDefinition<TSolution>) {
		const context = new z3.Context<string>('puzzle');
		this.#solver = new context.Solver();
		this.#context = createConstraintExtensions(context, this.#solver);
		this.#puzzle = puzzle.build(this.#context, this.#solver);
		this.#keys = [...this.#puzzle.keyAssignments];
	}

	public async nextSolution(): Promise<SolveResult<TSolution>> {
		if (this.#running) {
			throw new Error('A solve is already in progress for this session');
		}
		if (this.#terminal !== undefined) {
			return { status: this.#terminal };
		}

		this.#running = true;
		try {
			const previous = this.#previous;
			if (previous !== undefined) {
				// No keys means all satisfying models represent the same solution.
				const alternatives = this.#keys.map((key, index) =>
					key.neq(previous[index])
				);
				this.#solver.add(
					alternatives.length === 0
						? this.#context.off
						: this.#context.Or(...alternatives)
				);
			}
			const status = await this.#solver.check();
			if (status !== 'sat') {
				this.#terminal = status;
				return { status };
			}

			const model = this.#solver.model();
			const result = this.#render(model);
			this.#previous = this.#keys.map((key) => model.eval(key, true));
			return { status, ...result };
		} finally {
			this.#running = false;
		}
	}

	#render(model: Model<string>) {
		try {
			const { output, solution } = this.#puzzle.resolve(model);
			const scene = this.#puzzle.renderScene?.(solution);
			return scene ? { output, solution, scene } : { output, solution };
		} catch (cause) {
			throw new SolverRenderError(cause);
		}
	}
}

/** Convenience entry point when only the first solution is needed. */
export function solve<TSolution>(
	puzzle: PuzzleDefinition<TSolution>
): Promise<SolveResult<TSolution>> {
	return new SolverSession(puzzle).nextSolution();
}
