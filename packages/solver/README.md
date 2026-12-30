# Belle puzzle solvers

Belle's internal library of solvers for common logic puzzle types uses
[Z3](https://github.com/Z3Prover/z3).

## Grid input

[parseGrid](./src/lib/grid/parser.ts) reads square, hexagonal and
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
The [grid AST](./src/lib/grid/ast.ts) stores the selected `gridType` and the
original `source` on the document. Each node's span uses zero-based, half-open
UTF-16 offsets into that string. The formatter uses these spans to preserve
brackets while removing insignificant whitespace.
Every slot, including a hole, has a [lattice address](./src/lib/lattice-address.ts).
Array positions describe the written row and slot, not source columns or
lattice coordinates. For example, `<` decreases the next hex row's starting
`x` by one, while `>` leaves it unchanged because the `y` basis points right.

`gridCells(document)` yields each present address and its corresponding
cell nodes across layers, including `.` placeholders. `formatGrid(document)`
aligns slots without changing addresses and accepts a map of replacement
spellings keyed by cell node. Neither operation constructs a graph.

## Development

From `packages/solver`:

-   `pnpm build` compiles the package.
-   `pnpm test` runs the tests.
-   `pnpm test:update` runs the tests and updates snapshots.
-   `pnpm test:watch-and-update` reruns affected tests and updates snapshots as you edit.
