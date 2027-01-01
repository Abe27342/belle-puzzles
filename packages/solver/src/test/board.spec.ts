import { assert, expect, expectTypeOf, it } from 'vitest';
import { DualGraph } from '../lib/graph/dual-graph.js';
import type { LatticeGraphTypes } from '../lib/graph/lattice-graph.js';
import type { GridDocument } from '../lib/grid/ast.js';
import { formatGrid } from '../lib/grid/formatter.js';
import { materializeBoard } from '../lib/grid/board.js';
import { parseGrid } from '../lib/grid/parser.js';
import type { PuzzleModel } from '../lib/puzzle.js';
import { createCellSceneRenderer } from '../lib/scene/cell-scene.js';
import { createValueSceneRenderer } from '../lib/scene/value-scene.js';
import type {
	CartesianScene,
	HexagonalScene,
	TriangularScene,
} from '../lib/scene/scene.js';

it('retains the square document and indexes its cells in graph order', () => {
	const document = parseGrid(
		`. A
B .`,
		'square'
	);
	const board = materializeBoard(document);
	expect(board.document).toBe(document);
	const faces = [...board.graph.faces()];
	expect([...board.cells.keys()]).toEqual(faces);
	expect(board.cells.get(faces[0].down)?.[0]).toBe(
		document.layers[0].rows[1].slots[0]
	);
});

it('excludes missing squares from adjacency, rows, columns and scenes', () => {
	const board = materializeBoard(parseGrid('~..\n.~.\n...', 'square'));
	const grid = board.graph;
	const center = grid.getFace([1, 1]);
	expect(center.isInBounds()).toBe(false);
	expect(grid.getVertex([0, 0]).isInBounds()).toBe(false);
	expect(grid.getVertex([2, 2]).isInterior()).toBe(false);
	expect([...grid.faces()]).toEqual([...board.cells.keys()]);
	expect([...grid.faceRows()][1]).toEqual([center.left, center.right]);
	expect([...grid.faceColumns()][1]).toEqual([center.up, center.down]);
	expect([...center.right.namedEdges.left.incidentFaces()]).toEqual([
		center.right,
	]);
	const render = createCellSceneRenderer(board, { border: () => 'given' });
	const scene = render();
	expect(scene.cells).toHaveLength(7);
	expect(scene.cells).not.toContainEqual({ x: 0, y: 0 });
	expect(scene.cells).not.toContainEqual({ x: 1, y: 1 });
	expect(scene.marks).toHaveLength(6);
});

it('links each patch face to its original cells across layers, including through the dual', () => {
	const document = parseGrid(
		`| A .
< B ~

| . 2
< . ~`,
		'hexagonal',
		2
	);
	const grid = materializeBoard(document);
	const dual = new DualGraph<LatticeGraphTypes>(grid.graph);
	const face = grid.graph.getFace({ x: -1, y: 1 });
	const cells = grid.cells.get(dual.getVertex(face).primal);
	expect(grid.cells.size).toBe(3);
	expect(grid.cells.has(grid.graph.getFace({ x: 0, y: 1 }))).toBe(false);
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
	const grid = materializeBoard(
		parseGrid(
			`| . ~ .
< ~ . .`,
			'hexagonal'
		)
	);
	const borders: number[][] = [];
	const renderScene = createCellSceneRenderer(grid, {
		border(a, b) {
			borders.push([a.address.y, b.address.y]);
			return a.address.y === b.address.y ? 'answer' : undefined;
		},
	});
	const scene = renderScene();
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
	const grid = materializeBoard(
		parseGrid(
			`*-
3.`,
			'triangular'
		)
	);
	const up = { x: 0, y: 0, representative: { up: true } };
	const down = { x: 0, y: 0, representative: { up: false } };
	const renderScene = createCellSceneRenderer(grid, {
		tiles(face, solution: string | undefined) {
			return face.address.representative.up
				? [
						{
							layer: 'given',
							tile: {
								kind: 'number',
								value: Number(grid.cells.get(face)?.[0].value),
							},
						},
				  ]
				: solution
				? [
						{ tile: { kind: 'shade' }, layer: 'answer' },
						{
							tile: { kind: 'label', value: solution },
							layer: 'answer',
						},
				  ]
				: [];
		},
		border: (_a, _b, solution) => (solution ? 'answer' : undefined),
	});
	const preview = renderScene(undefined);
	const scene = renderScene('A');
	expectTypeOf(scene).toEqualTypeOf<TriangularScene>();
	expect(preview).toEqual({
		type: 'triangular',
		cells: [up, down],
		marks: [{ kind: 'number', layer: 'given', value: 3, at: up }],
	});
	expect(scene.marks).toEqual([
		{ kind: 'number', layer: 'given', value: 3, at: up },
		{ kind: 'shade', layer: 'answer', at: down },
		{ kind: 'label', layer: 'answer', value: 'A', at: down },
		{ kind: 'cell-border', layer: 'answer', from: up, to: down },
	]);
});

it('previews numeric givens and keeps overlays alongside solved lattice values', () => {
	const grid = materializeBoard(parseGrid('| . .', 'hexagonal'));
	const [a, b] = grid.graph.faces();
	const render = createValueSceneRenderer(grid, {
		givens: new Map([[a, 0]]),
		clues: new Map([[b, [{ kind: 'shade' }]]]),
		border: (_a, _b, solution) => solution && 'answer',
	});
	const preview = render();
	const solved = render(
		new Map([
			[a, 0],
			[b, 2],
		])
	);
	expectTypeOf(solved).toEqualTypeOf<HexagonalScene>();
	expect(preview.marks).toEqual([
		{ at: a.address, kind: 'number', value: 0, layer: 'given' },
		{ at: b.address, kind: 'shade', layer: 'given' },
	]);
	expect(solved.marks).toEqual([
		...preview.marks,
		{ at: b.address, kind: 'number', value: 2, layer: 'answer' },
		{
			from: a.address,
			to: b.address,
			kind: 'cell-border',
			layer: 'answer',
		},
	]);
});

it('accepts the decoded solution type from the model render hook', () => {
	const grid = materializeBoard(parseGrid('| .', 'hexagonal'));
	const model: Pick<PuzzleModel<number>, 'renderScene'> = {};
	model.renderScene = createCellSceneRenderer(grid, {
		tiles(_face, value) {
			expectTypeOf(value).toEqualTypeOf<number>();
			return [{ tile: { kind: 'number', value }, layer: 'answer' }];
		},
	});
	expect(model.renderScene(7).marks).toEqual([
		{ kind: 'number', value: 7, layer: 'answer', at: { x: 0, y: 0 } },
	]);
});

it('narrows a dynamically selected grid together with its scene and cell addresses', () => {
	function check(document: GridDocument) {
		const grid = materializeBoard(document);
		if (grid.gridType === 'triangular') {
			const [face] = grid.graph.faces();
			expect(face.address.representative.up).toBe(false);
			expectTypeOf(
				createCellSceneRenderer(grid)()
			).toEqualTypeOf<TriangularScene>();
		} else if (grid.gridType === 'hexagonal') {
			expectTypeOf(
				createCellSceneRenderer(grid)()
			).toEqualTypeOf<HexagonalScene>();
		} else {
			const [face] = grid.graph.faces();
			expect(face.right).toBe(grid.graph.getFace([1, 0]));
			expectTypeOf(
				createCellSceneRenderer(grid)()
			).toEqualTypeOf<CartesianScene>();
		}
	}
	check(parseGrid('..', 'square'));
	check(parseGrid('-\n.', 'triangular'));
	check(parseGrid('| .', 'hexagonal'));
});
