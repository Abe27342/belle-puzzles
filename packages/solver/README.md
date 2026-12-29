# Belle puzzle solvers

Belle's internal library of solvers for common logic puzzle types uses
[Z3](https://github.com/Z3Prover/z3).

## Grid input

Use `.` for an empty cell, `[12]` for a multi-digit clue and, on non-square boards, `~` for a missing cell.
Spaces do not determine positions.

**Hexagonal:** Start with `|`. Prefix each subsequent row with `<` or `>`
to shift its first slot half a cell left or right relative to the preceding row.

```text
 | 2 .
< . 3 1
 > 3 .
```

**Triangular:** Begin with an alternating header of `*` (upward tip) and
`-` (top edge). Every row has the header's width, counting holes.

```text
* - * - *
~ ~ 3 ~ ~
~ . . . ~
2 . . . 3
```

Use [parseGridLayout](./src/lib/grid-layout.ts) for structural validation,
source locations and formatting on all three grids. For square boards, use
[CartesianGridGraph](./src/lib/graph/cartesian-grid.ts) and the Cartesian
scene helpers. For hexagonal and triangular boards,
[CellBoard](./src/lib/graph/cell-board.ts)
materializes shared corners and edges. Its `adjacency` graph has one vertex
per present cell and one edge per shared side. Use `cell.node` to look up a
cell's variables on that graph. [createCellScene](./src/lib/scene/cell-scene.ts)
can produce both a preview and a solved diagram from the same board.
Switch on the [scene](./src/lib/scene/scene.ts) `type`: square scenes use
dimensions and doubled coordinates, while hexagonal and triangular scenes
list their cells by [lattice address](./src/lib/lattice-address.ts). The
integer coefficients `x` and `y` count translations right and down-right.
Triangles require `representative: { up: boolean }`; hexagons omit it.
Cell marks use `at` and shared borders use `from` and `to`, all full
addresses independent of cell order.

## Development

From `packages/solver`:

-   `pnpm build` compiles the package.
-   `pnpm test` runs the tests.
-   `pnpm test:update` runs the tests and updates snapshots.
-   `pnpm test:watch-and-update` reruns affected tests and updates snapshots as you edit.
