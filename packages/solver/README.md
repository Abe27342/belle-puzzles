# Belle puzzle solvers

Belle's internal library of solvers for common logic puzzle types uses
[Z3](https://github.com/Z3Prover/z3).

## Grid input

[parseGridLayout](./src/lib/grid-layout.ts) reads square, hexagonal and
triangular text grids. Puzzle parsers interpret the clues. Whitespace does
not position cells; brackets group a clue such as `[12]` into a single slot.
Blank lines separate layers, which must describe the same layout.

**Square:** Each row has the same number of slots.

**Hexagonal:** Start with `|`. Prefix each subsequent row with `<` or `>`
to shift its first slot half a cell left or right relative to the previous
row. Rows may have different lengths.

```text
 | 2 .
< . 3 1
 > 3 .
```

**Triangular:** Begin with an alternating header of `*` (upward tip) and
`-` (top edge). Orientations reverse on each subsequent row. Every row
has the header's width, counting holes.

```text
* - * - *
~ ~ 3 ~ ~
~ . . . ~
2 . . . 3
```

On non-square grids, `~` reserves a slot without creating a cell.
`layoutCells` yields each present cell's [address](./src/lib/lattice-address.ts)
and corresponding tokens across all layers. `formatGridLayout` aligns slots
without changing addresses and can replace individual tokens by identity.

## Development

From `packages/solver`:

-   `pnpm build` compiles the package.
-   `pnpm test` runs the tests.
-   `pnpm test:update` runs the tests and updates snapshots.
-   `pnpm test:watch-and-update` reruns affected tests and updates snapshots as you edit.
