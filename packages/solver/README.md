# Belle puzzle solvers

Belle's internal library of solvers for common logic puzzle types uses
[Z3](https://github.com/Z3Prover/z3).

## Development

From `packages/solver`:

-   `pnpm build` compiles the package.
-   `pnpm test` runs the tests.
-   `pnpm test:update` runs the tests and updates snapshots.
-   `pnpm test:watch-and-update` reruns affected tests and updates snapshots as you edit.
