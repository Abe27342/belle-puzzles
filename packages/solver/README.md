# Belle puzzle solvers

Belle's internal library of solvers for common logic puzzle types uses
[Z3](https://github.com/Z3Prover/z3).

## Solver output

For every satisfiable result from `solve` or `SolverSession.nextSolution`,
`output` is ready-to-display text, `solution` is the puzzle's decoded value,
and `scene` is an optional diagram. Consumers don't need to know the grid type.

`PuzzleDefinition<TSolution>.build` returns a model whose `resolve` method
produces both `output` and `solution` from a Z3 assignment. Subclasses of
[CartesianGridPuzzle](./src/lib/cartesian-grid-puzzle.ts) implement `buildModel`
instead: the base class resolves the graph bindings once, passes the display
to the solution decoder, and formats it with `renderCartesianGrid`.

## Grid input

Fillomino, Nurikabe, Slitherlink, Numberlink, Country Road, Moon or Sun, Kuromasu,
Light Up, Hitori, Ripple Effect, Heyawake, Minesweeper, Suguru, Yin-Yang and Norinori support
square, hexagonal and triangular grids. In Nurikabe, islands
and sea connect across shared edges. The sea cannot surround an interior
vertex (four squares, three hexagons or six triangles). Missing cells break
the ring, just like the outside of the board.

Slitherlink draws one loop along cell sides. Clues count selected sides
(up to 4 on squares, 6 on hexagons and 3 on triangles). Numberlink joins
equal pairs through cell centers, using every cell. Country Road draws a
single loop through cell centers. Enter room labels and visited-cell counts
as two matching grids, repeating any row shifts, triangle headers and holes.

Moon or Sun uses the same two-grid format, with `M` for moon, `S` for sun
and `.` for empty cells in the second grid. The loop enters and leaves each
room once. It must visit at least one symbol per room, all instances of that
symbol and none of the other. Alternate symbols along the loop, not across
every pair of neighboring rooms.

Hexagonal and triangular text solutions draw paths with `-`, `|`, `/` and
`\`. Slitherlink marks loop vertices with `+` and unused vertices with `.`.
Numberlink, Country Road and Moon or Sun draw paths between cell centers,
using `.` for unclued cells and `~` for holes. Country Road and Moon or Sun
show room borders only in the Penpa diagram.

[Sight lines](./src/lib/grid/sight-lines.ts) follow the two lattice axes on
squares and three axes (`a`, `b`, `b - a`) on hexagons and triangles. A line
visits alternating up and down triangles, not just triangles with the same
orientation. Holes split lines. Kuromasu counts each visible white cell once,
even when two rays reach it. Light Up walls block light and count bulbs only
across shared edges. Hitori compares numbers along a whole line, including
across shaded cells.

Use `sightLines(board).lines()` for all maximal lines, or `faceLines()` on
a Cartesian grid for rows followed by columns. `adjacentFacePairs('edge')`
and `adjacentFacePairs('vertex')` visit each unordered pair once. For a single
face, `vertexNeighbors()` skips holes; `getNeighborRing()` keeps missing
positions so that cyclic runs cannot jump across gaps.

Ripple Effect and Heyawake use two aligned grids: room labels, then
numeric clues. Repeat any shifts, triangle headers and holes on both layers.
In Ripple Effect a room of size `n` contains 1 through `n` once each.
Two copies of `k` on a line need at least `k` intervening cells. In
Heyawake a clue counts shaded cells in its room, and an unbroken white
run cannot cross two room borders, even if it returns to the same room.

Select a grid type below the editor before loading
its example or entering clues. Switching keeps the current text and
reinterprets it; it does not convert the board. Select **Diagram (Penpa)**
in the Solutions pane to preview the givens. The first solution replaces
the preview, adding the answers in blue. **Format grid** (Shift+Alt+F in
the puzzle text editor) aligns the current text, and **Undo format** restores
the previous draft until the next edit. Shared links include the grid type;
existing square links still work.

Catalog entries list inputs in default-first order. `registerPuzzle` defaults
to square grid syntax. Set `syntax` for doubled resolution, clue lists or
plain text. Every grid parser must provide `preview(text)`. Only
`syntax: 'plain-text'` skips diagrams. Formatting remains optional.

For Cartesian puzzles, choose the simplest preview implementation that fits:

-   Extend `CellValuePuzzle` and supply `cellGivens` for values on faces.
-   For paths and regions, extend `DiagramPuzzle` and implement
    the `sceneRenderer` getter as in [Masyu](./src/puzzles/masyu.ts) or
    [Shikaku](./src/puzzles/shikaku.ts). The preview calls the renderer without
    a solution. Pass `this` to the edge model factory to use the same renderer
    for solved diagrams.
-   If the solution renderer needs solver state, extend `PreviewPuzzle` directly
    and implement `preview()` on the parsed puzzle. Keep the solver-specific
    rendering in `buildModel`.

Use [registerGridPuzzle](./src/catalog.ts) for puzzles that accept grid
documents. List only supported geometries; the first is the default.

```ts
registerGridPuzzle({
	name: 'Example',
	instructions: 'Enter numeric clues.',
	grids: {
		square: { example: '1.' },
		hexagonal: { example: '| 1 .' },
		triangular: { example: '* -\n1 .' },
	},
	parser: ExamplePuzzle,
});
```

The catalog parses the grid structure and handles formatting, so even
unfinished clues can be aligned. `ExamplePuzzle.fromGrid(document)` interprets
the clues and can switch on `document.gridType` to return different puzzle
implementations. Each must implement `preview()` on the parsed puzzle. Parsing and
previewing do not load Z3.

[Fillomino](./src/puzzles/fillomino.ts) uses the same class for all three
geometries. Its `fromGrid` method calls `materializeBoard` and reads clues from
the cells keyed by primal face. Its `build` method calls `createCellValueModel`
and constrains those faces via the dual graph.

Assign the return value of `registerGridPuzzle` to `static readonly registration`.
`describeSuiteFromTestData(ExamplePuzzle)` solves and snapshots the example for
each registered geometry. Additional test cases use the default geometry,
as does `puzzleInput(ExamplePuzzle.registration).parser.fromText(text)`.

[parseGrid](./src/lib/grid/parser.ts) reads square, hexagonal and
triangular text grids. Puzzle parsers interpret the clues. Whitespace does
not position cells; brackets group a clue such as `[12]` into a single slot.
Blank lines separate layers, which must describe the same layout.

**Square:** Each row has the same number of slots.

The [rectangular helpers](./src/lib/text-grid.ts) use the same square parser
but reject holes by default. Pass `{ allowHoles: true }` to `parseFaceClues`
when a puzzle supports missing faces.
`parseTextGrids` visits aligned values in row-major order, skipping positions
that are dots in every layer. `parseFaceClues` returns a square `board` and a
`givens` map keyed by its faces. Pass that board to `super(board)` so the
model and preview use the same faces. `parseVertexClues` returns vertex
coordinates and dimensions; use `rectangularBoard(size)` for this and other
custom rectangular formats. `parseDoubledResolutionGrid`
reads one odd-sized layer and dispatches by coordinate parity, using different
placeholders for vertices, edges and faces. All validate the entire layout
before calling puzzle code.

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

Use `.` for an empty playable cell and `~` for a missing cell. All
multi-geometry puzzles accept holes. Masyu, Shikaku, Tatamibari, Shingoki
and Hotaru Beam also accept square holes.
Square rows must have equal widths, and holes must match across layers.
Paths cannot cross missing cells, but Slitherlink can follow their boundaries.
Rectangles must consist entirely of playable cells.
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

Square and triangular grids center each column's entries within the width of
its longest spelling across all layers, including replacements. A wide clue
such as `[10]` only widens its own column. Hexagonal grids use uniform spacing
so that `<` and `>` always shift a row by exactly half a cell.

### Neighborhoods and rooms

Minesweeper clues count mines in all other cells sharing a vertex. Suguru
(Tectonic) uses the same neighborhood to forbid equal numbers. Enter room
labels, a blank line, then known numbers or dots; a room of size n uses 1 to n.
Yin-Yang uses `B`, `W` and `.`. Both colors connect across edges and neither
may fill the ring around an interior vertex. Norinori takes room labels only:
shade two cells per room, forming isolated dominoes that may cross room borders.

### Stars, tents and water

Star Battle uses room labels. For multiple stars per row, column and room,
put the count above the grid followed by a blank line. Tents and Trees (`T`
for trees, `.` elsewhere) and Aquarium (room labels) take column totals above
the board and row totals on the left. Like Kin-Kon-Kan, enclose the interior
in a frame with one dash per column. Use dots for missing clues or leave off
empty gutters. Only tent positions distinguish solutions, not tree pairings.

```text
  20201
 +-----+
2|.T...|
0|T.T..|
3|.T.T.|
 +-----+
```

### Latin squares and sight clues

Latin Square takes digits and dots. Futoshiki uses double resolution; each
inequality points toward the smaller number. Skyscrapers and Easy as ABC
use the same frame as Kin-Kon-Kan, with clues on any of the four sides.
Read inward, counting new height records or taking the first nonblank letter.
To change the ABC alphabet, add a first line such as `Alphabet: ABCD`.

### Connected shading

Tapa clues give unordered runs around a cell (`[21]`, `[1,1]`, or `0`).
Canal View counts consecutive shaded cells looking outward in four directions.
Creek instead takes a grid of vertex counts, one row and column larger than
the board. Aqre takes room labels, a blank line and a matching grid of counts
with at most one clue per room. Use dots for missing clues.

### Piece inventories

Dominosa uses all unordered pairs from zero through the largest given;
override with a first line like `Dominoes: 0-0 0-1`. Battleships uses the
same outside totals as Tents and accepts a `Fleet: 3 2 1` line listing lengths.
Statue Park uses `B` and `W` for required and forbidden cells. List shapes
with `Pieces: L O I` or custom bitmaps such as `##/#.`. Repeat a piece for
multiple copies. Rotations and reflections are allowed.

### Nonograms

Nonogram (also called Edel) uses blank-line-separated clue lists instead of a
grid. Square puzzles take rows then columns. Hexagonal puzzles take three lists:

1. Rightward runs, rows ordered top to bottom.
2. Up-left runs, diagonals ordered left to right.
3. Down-left runs, diagonals ordered left to right.

The three line counts determine a hexagon with equal opposite sides. For
example, counts of 3, 4, 4 give rows of 3, 4, 3 cells.

Triangular grids use the same three directions. Each triangle counts as one
cell, alternating between upward and downward orientations along a line.
Three equally long lists give an upright equilateral triangle. For a hexagon
of triangles, put `hexagon` on its own line before the first list. The list
lengths must then sum to an even number and each must be less than the sum
of the other two. For example, three lists of four clues give rows of 1, 3,
5, 7 cells by default, or 5, 7, 7, 5 with `hexagon`.

Enter one line of
space-separated lengths per clue, or `0` for no runs. For colored puzzles,
repeat the lists with one symbol per run (`0` for empty lines), then add a
palette with one `symbol = color` per line. Different colors may touch;
successive runs of the same color need a gap.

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
	const neighbor = hexagonalTiling.translateLattice(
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
of a hole. Two faces are neighbors if they share an edge, not just a corner.

```ts
const a = { x: 0, y: 0 };
const b = { x: 1, y: 0 };
const patch = new LatticePatch(hexagonalTiling, [a, b]);
const face = patch.getFace(a);
const [neighbor] = face.neighbors();
// neighbor === patch.getFace(b) === face.translateLattice(new Vector(1, 0))

const border = [...face.boundary()].find((edge) => edge.leftFace === neighbor);
// Walking the shared border clockwise around face puts neighbor on the left.
```

The patch implements [PlanarGraph](./src/lib/graph/grid.ts). These two
hexagons share one edge and its endpoints, so the patch has 10 vertices,
11 edges and 2 faces.

`LatticePatchBase` owns the traversal and identity caches. Its constructor
accepts a family of face, vertex, edge and directed-edge constructors so a
specialized patch can preserve its entity types through every lookup.
`translateLattice` takes integer coefficients of the basis vectors, not a
displacement in drawing coordinates. It never changes the representative.

`CartesianGridGraph` takes an iterable of square addresses in source order.
The patch's `bounds` give inclusive min/max translation coordinates; use
`isInBounds()` for membership, not the bounding rectangle. Its basis is
`(2, 0), (0, 2)`, with the origin square centered
at `(1, 1)`. On a square face, `face.right`, `face.translate(Direction.E)`
and `face.translateLattice(new Vector(1, 0))` return the same object.
Geometric `translate` uses doubled coordinates and can even move a horizontal
edge to a vertical one. A square patch needs at least one face, so vertex
grids require at least two rows and two columns.

`getFace`, `translateLattice` and the two faces of a directed edge let you navigate
the infinite tiling. Use `isInBounds()` to check membership. Visiting a hole
or an exterior face never adds it to the patch. `faces()` follows input order;
`edges()` and `vertices()` follow the first occurrence on a clockwise boundary.
The patch creates each element on demand and caches it by representative
and translation. Different paths to the same element within a patch return
the same object, so it can serve as a map key. Use the face itself as the
key, not its address: addresses identify positions by value.

### Dual graphs

Represent displayed cells by primal faces. Use `parseFaceClues` for clues at
cell centers. Key cell values and room partitions by `GridFace`.
Faces already expose `neighbors()` for ordinary connectivity. Reserve
`GridVertex` for actual intersections, such as Gokigen Naname clues.

For binary paths on multiple geometries, use [PathPuzzle](./src/lib/grid/path-puzzle.ts)
for paths along cell sides or `CenterPathPuzzle` for paths across them.
Both use the same [path canvas](./src/lib/grid/path-output.ts) for all three
geometries. Text and diagrams derive their paths from the decoded edge values.
The [room graph](./src/lib/grid/room-graph.ts) uses the partition's room arrays
as vertices. Each edge groups all dual links between the same two rooms, so
constraints can count individual crossings or reason about adjacent rooms.
For square-only paths through cell centers, use `outputFactories.cellPathGrid` and
[createCellPathModel](./src/lib/edge-value-model.ts). Its variables and
solutions are keyed by dual edges, and `model.constraints` operates on
`model.dual`. Each segment crosses its `edge.primal` at right angles.
For paths along grid lines, such as Slitherlink, use primal edges instead.

Use a [DualGraph](./src/lib/graph/dual-graph.ts) when a puzzle puts values
on cells but a constraint operates on vertices. The same construction works
on a Cartesian grid or a lattice patch. It uses clockwise face boundaries,
not the coordinates of cell centers.

| Primal element                      | Dual element                                  |
| ----------------------------------- | --------------------------------------------- |
| Included face                       | Vertex                                        |
| Edge between two included faces     | Edge                                          |
| Directed traversal of a shared edge | Crossing from its right face to its left face |
| Vertex surrounded by included faces | Face                                          |

```ts
const grid = CartesianGridGraph.rectangle({ faceWidth: 3, faceHeight: 3 });
const dual = new DualGraph<CartesianGraphTypes>(grid);
const cell = grid.getFace([0, 0]);
const vertex = dual.getVertex(cell);
// vertex.primal === cell
// dual.getEdge(cell.namedEdges.top) === undefined
// dual.getEdge(cell.namedEdges.right) connects the first two cells.
```

The dual has 9 vertices, 12 edges and 4 faces. There is no vertex for the
exterior. Removing the central cell leaves an eight-vertex cycle but **no
dual faces**: every primal vertex now touches a boundary. A hole is not a
cell, and an enclosed region is not by itself a reason to add a dual face.
Taking the dual twice therefore need not recover the original board.

### Room partitions

[partitionRooms](./src/lib/polyomino-rooms.ts) groups equally labelled faces
connected by shared edges. A repeated label can name several disconnected
rooms. Rooms and their members follow board order, using the graph's own faces.

[Room models](./src/lib/grid/room-models.ts) separate clue display from rules.
`RoomShadingPuzzle.createModel` enforces only binary colors; explicitly assert
`roomCountConstraints` to apply counts. `RoomNumberPuzzle.createModel` fixes
givens and bounds numbers by the largest room. Assert `roomPermutationConstraints`
to require 1 through each room's own size exactly once.

```ts
const rooms = partitionRooms(board, (face) => board.cells.get(face)![0].value);
```

For two-layer inputs on any geometry, `materializeRoomBoard` returns the
parsed board, its partition and face-keyed givens. Use `roomCounts` when
only one clue is allowed per room. `withRoomTextOutput` draws square room
borders or fills the second layer while preserving non-square room labels.

`parsePolyominoBoard` returns the board, its room partition, and numeric
givens. Pass the partition to `scene.rooms` for diagrams or call
`bindRoomBorders(grid, rooms, output)` for Cartesian text borders.

### Shapes and placements

Every lattice patch, including a Cartesian grid, can intern a
[polyomino](./src/lib/graph/polyomino.ts) from its faces. Use `graph.polyomino()`
for the whole patch or supply a subset, such as a room:

```ts
const region = graph.polyomino(rooms.roomOf(start));
const pair = graph.polyomino([start, neighbor]);
for (const placement of region.placementsForShape(pair)) {
	// placement.faces contains canonical faces of the target graph.
}
```

`union` and `intersect` combine sets on one patch. `translateLattice` moves
by integer basis steps, even beyond the patch. An out-of-bounds shape can
still serve as a template. Placements must fit entirely in the target set,
including around holes. Each distinct placement appears once.

The built-in tilings declare a counterclockwise turn and a vertical mirror.
`rotate()` turns squares by 90 degrees and hexagons and triangles by 60.
On triangles a turn swaps up and down; translation never does. Placement
tries all declared symmetries by default. Pass `allowRotations: false` and
`allowReflections: false` together for translation alone. Tilings without
declared symmetries always use translation alone.

On square grids `grid.polyominoAt([[0, 0], [1, 0]])` resolves whole-cell
coordinates to the same shape as `grid.polyomino([face, face.right])` for
the origin face. [LITS](./src/puzzles/lits.ts) uses `squareTetrominoes(grid)`
to place L, I, T and S within rooms and forbid filled O shapes anywhere.

### Cell value models

[createCellValueModel](./src/lib/grid/cell-value-model.ts) assigns a finite-domain
integer to each primal face. Pass `this` from any puzzle with a `board`.
The result always has face-keyed `variables`, mutable graph bindings, a
solution decoder and uniqueness keys. An existing `output` seeds the bindings.

`createBinaryCellModel` restricts these integers to 0 and 1 and exposes
`isSelected(face)`. [createShadingModel](./src/lib/grid/shading.ts) interprets
them as white and black. Both enforce only the domain and explicit fixed
values. Add counts, connectivity, independence and forbidden rings separately;
displaying a clue does not constrain its cell.

[LatinPuzzle](./src/lib/grid/latin-model.ts) fixes givens and requires each
symbol once per row and column. Only a short alphabet permits repeated blanks.
For puzzles with their own domains, `addLatinConstraints` adds row and column
distinctness only. Use `addDistinctGroups` for extra groups such as Sudoku
blocks. Edge inequalities and frame clues are separate rules.

Return the model directly from a Cartesian `buildModel`. In a standalone
`build`, use `withBoardTextOutput(this.board, model)` for bordered square text
or first-layer cell replacements in the original hexagonal or triangular
layout. For a custom layout, `graphModel(model, render)` passes the same
resolved display to the decoder and your text renderer.

```ts
const model = createCellValueModel(context, solver, this, {
	values: [1, 2, 3, 4, 5, 6, 7, 8, 9],
	fixedValues: this.#givens,
	scene: { rooms: this.#blocks },
});
```

Use `faces` to limit variables to playable cells (for example, Kakuro).
`fixedValues` constrains variables and supplies numeric givens unless
`scene.givens` replaces them. A scene clue alone never fixes a value.
`glyphs` overrides the default numeric or tile-derived text with a table
or a function returning a table per face. Cartesian `bind` can place or
skip a binding when composing other outputs.

Materialized square grids use bordered text. Lattice grids replace solved
cells in the first layer while preserving the document layout. Fillomino's
`separateRegions` draws answer borders between unequal neighbors in diagrams
and omits the corresponding dividers between equal values in square text.

### From a parsed grid to a scene

`Board<T>` pairs a geometry tag with its graph. Cartesian puzzles expose
`this.board` and keep `this.grid` as shorthand for `this.board.graph`.
[materializeBoard](./src/lib/grid/board.ts) creates a `ParsedBoard<T>` from
a square, hexagonal or triangular document. It retains `document` and maps
each present face in `cells` to the original syntax nodes in layer
order, so a solver can use their spans for diagnostics or pass individual
nodes to `formatGrid` as replacement keys.

[createCellSceneRenderer](./src/lib/scene/cell-scene.ts) accepts any `Board`,
including a `ParsedBoard`. The geometry determines the callback
face type, available tiles, and returned scene. Code supporting multiple
geometries can use numbers, corner numbers, circles, labels and shading;
square-only code can also use tiles such as arrows and mirrors.

```ts
const document = parseGrid(
	`| A A
< ~ B`,
	'hexagonal'
);
const grid = materializeBoard(document);
const renderScene = createCellSceneRenderer(grid, {
	tiles(face) {
		const [cell] = grid.cells.get(face)!;
		return [{ tile: { kind: 'label', value: cell.value }, layer: 'given' }];
	},
	border(a, b) {
		return grid.cells.get(a)![0].value !== grid.cells.get(b)![0].value
			? 'given'
			: undefined;
	},
});
const preview = renderScene();
```

This draws three labels and two borders separating `B` from its neighbors.
The border callback runs once per shared edge, not on the outline or around
holes. Neither the grid nor the preview requires a solver model.

For a solution, assign the returned function to `model.renderScene`.
Both callbacks receive the decoded solution
as their last argument: `tiles(face, solution)` and `border(a, b, solution)`.
Each call builds a fresh scene, so drawing a solution leaves the preview intact.

For numeric values keyed by face, [createValueSceneRenderer](./src/lib/scene/value-scene.ts)
supplies the tile and layer logic. Call it without a solution to preview the
puzzle, or pass a solution map to include answers:

```ts
const render = createValueSceneRenderer(board, {
	givens,
	border: (a, b, solution) =>
		solution && solution.get(a) !== solution.get(b) ? 'answer' : undefined,
});
const preview = render();
model.renderScene = render;
```

`givens` replace the answer on a face with a number or a list of tiles.
`clues` add tiles without replacing the answer, such as a room product
above a digit. `tile` changes how solved values appear. `rooms` draws given
borders between rooms; `border` can add more borders within them. For square
grids, `marks` accepts overlays that aren't attached to cells, such as edge clues.

Square scenes list display cells in lattice coordinates. Marks stay in doubled
coordinates: cell `(x, y)` has center `(2x + 1, 2y + 1)`. For clue gutters,
include the extra cells (even at negative addresses) without shifting board
marks. Penpa derives the display bounds from the cells and translates all
marks together.

## Development

From `packages/solver`:

-   `pnpm build` compiles the package.
-   `pnpm test` runs the tests.
-   `pnpm test:update` runs the tests and updates snapshots.
-   `pnpm test:watch-and-update` reruns affected tests and updates snapshots as you edit.
