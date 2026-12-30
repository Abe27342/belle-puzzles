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

## Periodic tilings

A [PeriodicTiling](./src/lib/graph/periodic-tiling.ts) describes an infinite
edge-to-edge tiling with two independent translation vectors **a** and **b**
and a finite set of polygons. Supply one polygon from each **orbit**: two
faces belong to the same orbit if an integer combination of the periods
translates one onto the other. These polygons form a **fundamental domain**.
Rotations don't count: the two orientations of a triangle need distinct
representatives, as do the four orientations of a Cairo pentagon.

![Four tilings with colored face representatives and arrows for both periods](./periodic-tilings.svg)

Within each panel, the saturated tiles form one fundamental domain. Each
lighter tile is a translation of the saturated tile of the same hue. For
example, translating a teal triangle always gives another teal triangle,
never a gold one.

The arrows labeled **a** and **b** denote the basis vectors for the ℤ²
translation symmetry. The coordinates below each panel use the integer
coordinates in the [hexagonal and triangular definitions](./src/lib/graph/tilings.ts)
and the [square and Cairo test examples](./src/test/periodic-tiling.spec.ts).
We intentionally distort some tiles so their corners and centers have
integer coordinates. This preserves which faces, edges and vertices meet,
but not necessarily lengths or angles. The diagram rescales the axes for
readability, so use the labels rather than measuring the arrows.

Geometry is independent of the
input grammar: a square or Cairo example here doesn't register a puzzle.

### From polygons to a graph

List each polygon's corners clockwise with `y` increasing downwards.
Two corners represent the same vertex if their difference is `x*a + y*b`
for integers `x`, `y`. To identify the orbit of a point `p`, the builder
uses Cramer's rule. Its lattice coordinates are `det(p, b) / det(a, b)`
and `det(a, p) / det(a, b)`. Translating by a period changes each numerator
by a multiple of the denominator. The two nonnegative remainders modulo
`|det(a, b)|` therefore give an integer cache key for the vertex orbit.

A directed edge is keyed by its starting vertex orbit and the full vector
from start to end. The endpoint orbits alone would collapse all four sides
of a square: every corner belongs to the same orbit. Looking up the end
orbit with the negated vector finds the opposite traversal. The builder
creates both directions together, sharing one undirected edge.

Keeping only one vertex, edge or face per orbit gives a finite **quotient
graph**. The offset on a `Translated` reference records which copy to use.
Add offsets as you follow references; never deduplicate by representative
alone. For example, the square has just one face orbit. Crossing its top
and right edges reaches that same face at offsets `(0, -1)` and `(1, 0)`.
An undirected edge has no preferred direction. `edge.asDirectedEdge()`
returns one stable traversal, and its `inverse` gives the other. Both
share a placement, so inversion adds no offset. When walking a face's
boundary, use its directed edges directly to keep that face on the right.

```ts
const address = { x: 2, y: 1 };
const face = hexagonalTiling.representative(address);
for (const { representative: edge, offset } of face.boundary) {
	const across = edge.leftFace;
	const neighbor = hexagonalTiling.translate(
		across.representative.address,
		new Vector(address.x, address.y).add(offset).add(across.offset)
	);
	// Each neighbor has a different address but the same face representative.
}
```

The builder indexes the boundary segments, then walks them in input order
to link the faces. Both passes take expected linear time in the number of
segments in the fundamental domain, independent of puzzle size.

### From a tiling to a finite patch

A [LatticePatch](./src/lib/graph/lattice-graph.ts) selects faces by lattice
address. The patch includes their edges and vertices, even on the boundary
of a hole. Its [cell adjacency graph](./src/lib/graph/cell-adjacency.ts)
instead has a vertex for each selected face and an edge for each shared
border. Faces that meet only at a corner are not adjacent.

```ts
const a = { x: 0, y: 0 };
const b = { x: 1, y: 0 };
const patch = new LatticePatch(hexagonalTiling, [a, b]);
const face = patch.getFace(a);
const [neighbor] = face.neighbors();
// neighbor === patch.getFace(b) === face.translate(new Vector(1, 0))

const [link] = patch.adjacency.getVertex(face).outgoingEdges();
// link.to.face === neighbor
// link.border is the clockwise traversal with face on its right.
```

Each view implements [PlanarGraph](./src/lib/graph/grid.ts). In this example
the patch has 10 vertices, 11 edges and 2 faces. The adjacency graph has
2 vertices, 1 edge and no face objects. It has no vertices for missing cells
or the exterior.

`getFace`, `translate` and the two faces of a directed edge let you navigate
the infinite tiling. Use `isInBounds()` to check membership. Visiting a hole
or an exterior face never adds it to the patch. `faces()` follows input order;
`edges()` and `vertices()` follow the first occurrence on a clockwise boundary.
The patch creates each element on demand and caches it by representative
and translation. Different paths to the same element within a patch return
the same object, so it can serve as a map key.

## Development

From `packages/solver`:

-   `pnpm build` compiles the package.
-   `pnpm test` runs the tests.
-   `pnpm test:update` runs the tests and updates snapshots.
-   `pnpm test:watch-and-update` reruns affected tests and updates snapshots as you edit.
