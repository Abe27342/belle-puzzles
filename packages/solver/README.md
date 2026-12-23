# Solver

`@belle-puzzles/solver` is the starting point for logic puzzle solving in Belle
Puzzles. It provides graph-based puzzle models, solver sessions, parsers, rendering
helpers, and puzzle-specific solvers built on the upstream
[`z3-solver`](https://github.com/Z3Prover/z3/tree/master/src/api/js) library.

## Development

From the repository root:

```sh
pnpm --filter @belle-puzzles/solver build
pnpm --filter @belle-puzzles/solver test
```

The root build and test commands also include this package automatically.
Other workspace packages can depend on it using `"@belle-puzzles/solver": "workspace:0.0.1"`.

## Usage

The main entry point provides puzzle definitions and helpers without initializing
Z3. Execution helpers live in `@belle-puzzles/solver/runtime`, which initializes a
shared runtime using top-level await. Initialization failures reject the import;
an ESM environment with top-level await support is required.

### Verbal arithmetic

`VerbalArithmeticPuzzle.fromText` parses one expression or equation per nonblank
line. Its `expressions` array contains the ASTs in input order. At least one
expression is required. If several lines are invalid, the parser throws one
`AggregateError` with a diagnostic for each invalid line in the original input.

The puzzle's `build` method is the extension point for constraints. It currently
throws rather than returning an unconstrained solution. A plain-text puzzle
model supplies `keyAssignments` for solution enumeration, an `output` binding
that resolves the Z3 model to text, and `decodeSolution` for programmatic use.
It needs neither a grid nor a Penpa scene.

### Direct Z3 usage

For direct Z3 modeling with your own runtime, use the upstream API. For example,
this Node.js program finds two distinct digits with a sum of three:

```ts
import { init, killThreads } from 'z3-solver';

const z3 = await init();

try {
	const { Solver, Int, Distinct } = new z3.Context('puzzle');
	const solver = new Solver();
	const x = Int.const('x');
	const y = Int.const('y');

	solver.add(
		x.ge(1),
		x.le(9),
		y.ge(1),
		y.le(9),
		Distinct(x, y),
		x.add(y).eq(3)
	);

	const result = await solver.check();
	if (result === 'sat') {
		const model = solver.model();
		console.log(model.eval(x).toString(), model.eval(y).toString());
	} else {
		console.log(result);
	}
} finally {
	await killThreads(z3.em);
}
```

Keep the runtime alive while any consumer is using it; only the application
or test-suite owner should call `killThreads(z3.em)` when finished so Node.js can
exit, not individual puzzle solvers. Solver results can be `sat`, `unsat`, or
`unknown`; do not treat `unknown` as proof that a puzzle has no solution.

Create separate contexts for independent puzzle models; they can share the same
runtime. Long-running operations are serialized within a runtime. Separate
runtimes are useful for parallel solves, different initialization options, or
independent worker lifetimes, at the cost of additional initialization and memory.
The upstream `init()` remains available for those cases.
