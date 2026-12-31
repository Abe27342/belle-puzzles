import { assert, expect, expectTypeOf, it } from 'vitest';
import { DualGraph } from '../lib/graph/dual-graph.js';
import type { LatticeGraphTypes } from '../lib/graph/lattice-graph.js';
import type { CellGridType, GridDocument } from '../lib/grid/ast.js';
import { formatGrid } from '../lib/grid/formatter.js';
import { createLatticeGrid } from '../lib/grid/lattice-grid.js';
import { parseGrid } from '../lib/grid/parser.js';
import type { HexagonalScene, TriangularScene } from '../lib/scene/scene.js';

it('links each patch face to its original cells across layers, including through the dual', () => {
	const document = parseGrid(
		`| A .
< B ~

| . 2
< . ~`,
		'hexagonal',
		2
	);
	const grid = createLatticeGrid(document);
	const dual = new DualGraph<LatticeGraphTypes>(grid.patch);
	const face = grid.patch.getFace({ x: -1, y: 1 });
	const cells = grid.cells.get(dual.getVertex(face).primal);
	expect(grid.cells.size).toBe(3);
	expect(grid.cells.has(grid.patch.getFace({ x: 0, y: 1 }))).toBe(false);
	assert.isDefined(cells);
	expect(cells[0]).toBe(document.layers[0].rows[1].slots[0]);
	expect(cells[1]).toBe(document.layers[1].rows[1].slots[0]);
	const formatted = formatGrid(document, new Map([[cells[1], '7']]));
	expect(formatted).toBe(` | A .
< B ~

 | . 2
< 7 ~`);
});

it('emits only present hexagons and visits each shared edge once in input order', () => {
	const grid = createLatticeGrid(
		parseGrid(
			`| . ~ .
< ~ . .`,
			'hexagonal'
		)
	);
	const borders: number[][] = [];
	const scene = grid.createScene({
		border(a, b) {
			borders.push([a.address.y, b.address.y]);
			return a.address.y === b.address.y ? 'answer' : undefined;
		},
	});
	expectTypeOf(scene).toEqualTypeOf<HexagonalScene>();
	expect(scene.cells).toEqual([
		{ x: 0, y: 0 },
		{ x: 2, y: 0 },
		{ x: 0, y: 1 },
		{ x: 1, y: 1 },
	]);
	expect(borders).toEqual([
		[0, 1],
		[0, 1],
		[1, 1],
	]);
	expect(scene.marks).toEqual([
		{
			kind: 'cell-border',
			layer: 'answer',
			from: { x: 0, y: 1 },
			to: { x: 1, y: 1 },
		},
	]);
});

it('keeps opposite orientations at the same coordinates distinct in previews and answers', () => {
	const grid = createLatticeGrid(
		parseGrid(
			`*-
3.`,
			'triangular'
		)
	);
	const up = { x: 0, y: 0, representative: { up: true } };
	const down = { x: 0, y: 0, representative: { up: false } };
	const preview = grid.createScene();
	const scene = grid.createScene({
		tiles(face) {
			return face.address.representative.up
				? [
						{
							kind: 'number',
							layer: 'given',
							value: Number(grid.cells.get(face)?.[0].value),
						},
				  ]
				: [
						{ kind: 'shade', layer: 'answer' },
						{ kind: 'label', layer: 'answer', value: 'A' },
				  ];
		},
		border: () => 'given',
	});
	expectTypeOf(scene).toEqualTypeOf<TriangularScene>();
	expect(preview).toEqual({
		type: 'triangular',
		cells: [up, down],
		marks: [],
	});
	expect(scene.marks).toEqual([
		{ kind: 'number', layer: 'given', value: 3, at: up },
		{ kind: 'shade', layer: 'answer', at: down },
		{ kind: 'label', layer: 'answer', value: 'A', at: down },
		{ kind: 'cell-border', layer: 'given', from: up, to: down },
	]);
});

it('narrows a dynamically selected grid together with its scene and cell addresses', () => {
	function check(document: GridDocument<CellGridType>) {
		const grid = createLatticeGrid(document);
		if (grid.gridType === 'triangular') {
			const [face] = grid.patch.faces();
			expect(face.address.representative.up).toBe(false);
			expectTypeOf(grid.createScene()).toEqualTypeOf<TriangularScene>();
		} else {
			expectTypeOf(grid.createScene()).toEqualTypeOf<HexagonalScene>();
		}
	}
	check(parseGrid('-\n.', 'triangular'));
	check(parseGrid('| .', 'hexagonal'));
});
