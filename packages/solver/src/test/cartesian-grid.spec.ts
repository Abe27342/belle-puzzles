import { expect, it } from 'vitest';
import { Point, Vector } from '../lib/graph/cartesian-grid.js';
import {
	CartesianGridGraph,
	Direction,
	TetronimoShapes,
} from '../lib/graph/cartesian-grid.js';

it('shares specialized entities across lattice, coordinate and boundary navigation', () => {
	const grid = new CartesianGridGraph({ faceWidth: 2, faceHeight: 1 });
	const face = grid.getFace({ x: 0, y: 0 });
	const east = new Vector(1, 0);
	expect(face.translateLattice(east)).toBe(face.right);
	expect(face.translate(Direction.E)).toBe(grid.getFace([1, 0]));
	expect(face.translate(new Vector(2, 0))).toBe(face.right);
	expect(face.left.right).toBe(face);
	expect(face.left.isInBounds()).toBe(false);
	for (const side of face.boundary()) {
		expect(grid.getDirectedEdge(side.from, side.to)).toBe(side);
		expect(grid.getDirectedEdge(side.to, side.from)).toBe(side.invert());
		expect(side.from.right).toBe(side.translateLattice(east).from);
		expect(side.rightFace.right).toBe(face.right);
		expect(side.toUndirected().translate(Direction.E)).toBe(
			side.translateLattice(east).toUndirected()
		);
	}
	expect(face.namedEdges.top.translate(new Vector(-1, 1))).toBe(
		face.namedEdges.left
	);
});

it('provides named point and vector components', () => {
	const point = new Point(2, 3);
	const vector = new Vector(-1, 4);

	expect(point.x).toBe(2);
	expect(point.y).toBe(3);
	expect([...point]).toEqual([2, 3]);
	expect(point.add(vector)).toEqual(new Point(1, 7));
	expect(point.subtract(new Point(1, 1))).toEqual(new Vector(1, 2));

	expect(vector.dx).toBe(-1);
	expect(vector.dy).toBe(4);
	expect([...vector]).toEqual([-1, 4]);
});

it('reports face and vertex dimensions separately', () => {
	const faceGrid = new CartesianGridGraph({
		faceWidth: 4,
		faceHeight: 3,
	});
	expect(faceGrid.faceWidth).toBe(4);
	expect(faceGrid.faceHeight).toBe(3);
	expect(faceGrid.vertexWidth).toBe(5);
	expect(faceGrid.vertexHeight).toBe(4);

	const vertexGrid = new CartesianGridGraph({
		vertexWidth: 5,
		vertexHeight: 4,
	});
	expect(vertexGrid.vertexWidth).toBe(5);
	expect(vertexGrid.vertexHeight).toBe(4);
	expect(vertexGrid.faceWidth).toBe(4);
	expect(vertexGrid.faceHeight).toBe(3);
});

it('groups the same faces into ordered rows and columns on a rectangular grid', () => {
	const grid = new CartesianGridGraph({ faceWidth: 3, faceHeight: 2 });
	const rows = [...grid.faceRows()];
	const columns = [...grid.faceColumns()];
	expect(rows).toHaveLength(2);
	expect(columns).toHaveLength(3);
	for (const row of rows) {
		expect(row).toHaveLength(3);
	}
	for (const column of columns) {
		expect(column).toHaveLength(2);
	}
	for (let y = 0; y < 2; y++) {
		for (let x = 0; x < 3; x++) {
			expect(rows[y][x]).toBe(grid.getFace([x, y]));
			expect(columns[x][y]).toBe(rows[y][x]);
		}
	}
});

it('uses expanded centers for vertices, edges, and faces', () => {
	const grid = new CartesianGridGraph({
		faceWidth: 2,
		faceHeight: 2,
	});

	const topLeftVertex = grid.getVertex([0, 0]);
	const bottomRightVertex = grid.getVertex([2, 2]);
	const topEdge = grid.getEdge(topLeftVertex, topLeftVertex.right);
	const leftEdge = grid.getEdge(topLeftVertex, topLeftVertex.down);
	const face = grid.getFace([0, 0]);

	expect(topLeftVertex.center).toEqual(new Point(0, 0));
	expect(bottomRightVertex.center).toEqual(new Point(4, 4));
	expect(topEdge.center).toEqual(new Point(1, 0));
	expect(leftEdge.center).toEqual(new Point(0, 1));
	expect(face.center).toEqual(new Point(1, 1));
	expect(topLeftVertex.coord()).toEqual(new Point(0, 0));
	expect(topLeftVertex.coord('doubleGrid')).toEqual(new Point(0, 0));
	expect(bottomRightVertex.coord()).toEqual(new Point(2, 2));
	expect(bottomRightVertex.coord('doubleGrid')).toEqual(new Point(4, 4));
	expect(topEdge.coord()).toEqual(new Point(0.5, 0));
	expect(topEdge.coord('doubleGrid')).toEqual(new Point(1, 0));
	expect(leftEdge.coord()).toEqual(new Point(0, 0.5));
	expect(leftEdge.coord('doubleGrid')).toEqual(new Point(0, 1));
	expect(face.coord()).toEqual(new Point(0, 0));
	expect(face.coord('doubleGrid')).toEqual(new Point(1, 1));
	expect(grid.getFromCenter(new Point(0, 0))).toBe(topLeftVertex);
	expect(grid.getFromCenter(new Point(1, 0))).toBe(topEdge);
	expect(grid.getFromCenter(new Point(1, 1))).toBe(face);
});

it('treats a placement as a set of coordinates, independent of order or point identity', () => {
	const grid = new CartesianGridGraph({ faceWidth: 3, faceHeight: 2 });
	// a     b     intersect   union
	//  #                       #
	//  #     ##    #           ##
	const a = grid.getPolyomino([
		[1, 0],
		[1, 1],
	]);
	const b = grid.getPolyomino([
		[1, 1],
		[2, 1],
	]);
	expect(
		grid.getPolyomino(
			[
				[3, 3],
				[3, 1],
			],
			'doubleGrid'
		)
	).toBe(a);
	expect(a.intersect(b)).toBe(grid.getPolyomino([[1, 1]]));
	expect(a.union(b)).toBe(
		grid.getPolyomino([
			[1, 0],
			[1, 1],
			[2, 1],
		])
	);
	expect(b.intersect(grid.getPolyomino([[0, 0]])).size).toBe(0);
	expect(() =>
		grid.getPolyomino([
			[2, 0],
			[2, 0],
		])
	).toThrow(/unique points/);
});

it('transforms about the bounding box in doubled grid space', () => {
	const grid = new CartesianGridGraph({ faceWidth: 4, faceHeight: 3 });
	// Omitting the empty top row in all three views:
	// shape   rotate90 / flip   translate one cell right
	//  ##      ##                 ##
	//   #      #                   #
	const shape = grid.getPolyomino([
		[1, 1],
		[2, 1],
		[2, 2],
	]);
	expect(shape.topLeft).toEqual(new Point(3, 3));
	expect(shape.bottomRight).toEqual(new Point(5, 5));
	expect(shape.rotate90()).toBe(
		grid.getPolyomino([
			[1, 2],
			[1, 1],
			[2, 1],
		])
	);
	expect(shape.flip()).toBe(
		grid.getPolyomino([
			[2, 1],
			[1, 1],
			[1, 2],
		])
	);
	const shifted = shape.translate(new Vector(2, 0));
	expect(shape.translateLattice(new Vector(1, 0))).toBe(shifted);
	expect(shape.asFaceSet().translateLattice(new Vector(1, 0))).toBe(
		grid.polyomino(shifted.faces)
	);
	expect(shifted).toBe(
		grid.getPolyomino([
			[2, 1],
			[3, 1],
			[3, 2],
		])
	);
	expect(shifted.isInBounds()).toBe(true);
	expect(shifted.translate(new Vector(2, 0)).isInBounds()).toBe(false);
	expect(shifted.translate(new Vector(0, 2)).isInBounds()).toBe(false);
});

it('enumerates a translated pentomino at exactly the face positions that fit', () => {
	const grid = new CartesianGridGraph({ faceWidth: 4, faceHeight: 3 });
	const fixed = { allowReflections: false, allowRotations: false };
	const placements = [
		...grid.polyominos(
			[
				[5, -2],
				[4, -1],
				[5, -1],
				[6, -1],
				[5, 0],
			],
			'singleGrid',
			fixed
		),
	];
	// left   right
	//  #       #
	// ###     ###
	//  #       #
	const left = grid.getPolyomino([
		[1, 0],
		[0, 1],
		[1, 1],
		[2, 1],
		[1, 2],
	]);
	const right = grid.getPolyomino([
		[2, 0],
		[1, 1],
		[2, 1],
		[3, 1],
		[2, 2],
	]);
	expect(placements).toHaveLength(2);
	expect(new Set(placements)).toEqual(new Set([left, right]));
	expect([
		...grid.polyominos(
			[
				[0, 0],
				[0, 6],
			],
			'doubleGrid',
			fixed
		),
	]).toHaveLength(0);
	expect(() => [
		...grid.polyominos(
			[
				[0, 0],
				[1, 2],
			],
			'doubleGrid'
		),
	]).toThrow(/same grid object type/);
	expect(() => [...grid.polyominos([], 'singleGrid')]).toThrow(/empty/);
});

it('enables rotations and reflections independently on a rectangular board', () => {
	const grid = new CartesianGridGraph({ faceWidth: 2, faceHeight: 3 });
	// original   halfTurn   mirror   mirroredHalfTurn
	// #          ##          #       ##
	// #           #          #       #
	// ##          #         ##       #
	const original = grid.getPolyomino([
		[0, 0],
		[0, 1],
		[0, 2],
		[1, 2],
	]);
	const halfTurn = grid.getPolyomino([
		[0, 0],
		[1, 0],
		[1, 1],
		[1, 2],
	]);
	const mirror = grid.getPolyomino([
		[1, 0],
		[1, 1],
		[0, 2],
		[1, 2],
	]);
	const mirroredHalfTurn = grid.getPolyomino([
		[0, 0],
		[1, 0],
		[0, 1],
		[0, 2],
	]);
	for (const [allowRotations, allowReflections, expected] of [
		[false, false, [original]],
		[true, false, [original, halfTurn]],
		[false, true, [original, mirror]],
		[true, true, [original, halfTurn, mirror, mirroredHalfTurn]],
	] as const) {
		const placements = [
			...grid.polyominos(TetronimoShapes.L, 'doubleGrid', {
				allowRotations,
				allowReflections,
			}),
		];
		expect(placements).toHaveLength(expected.length);
		expect(new Set(placements)).toEqual(new Set(expected));
	}
});

it('partitions all connected four-face subsets among the five free tetrominoes exactly once', () => {
	const grid = new CartesianGridGraph({ faceWidth: 4, faceHeight: 3 });
	const faces = [...grid.faces()];
	const expected = new Set<string>();
	// Grow subsets by adjacency, independently of any template or transform.
	function grow(cells: typeof faces) {
		if (cells.length === 4) {
			expected.add(
				cells
					.map((f) => f.center.toString())
					.sort()
					.join(';')
			);
			return;
		}
		for (const cell of cells) {
			for (const neighbor of cell.neighbors()) {
				if (!cells.includes(neighbor)) {
					grow([...cells, neighbor]);
				}
			}
		}
	}
	for (const face of faces) {
		grow([face]);
	}
	const actual: string[] = [];
	for (const [name, count] of [
		['O', 6],
		['straight', 3],
		['T', 14],
		['skew', 14],
		['L', 28],
	] as const) {
		const placements = [
			...grid.polyominos(TetronimoShapes[name], 'doubleGrid'),
		];
		expect(placements, name).toHaveLength(count);
		for (const placement of placements) {
			actual.push(placement.points.map(String).sort().join(';'));
		}
	}
	expect(actual).toHaveLength(expected.size);
	expect(new Set(actual)).toEqual(expected);
});

it('enumerates only placements contained in an offset room, not its bounding box', () => {
	const grid = new CartesianGridGraph({ faceWidth: 6, faceHeight: 5 });
	// Room at (1, 1): the missing top-left corner and central hole
	// rule out placements that a bounding-box-only search would accept.
	//  ###
	// # ##
	// ####
	const room = grid.getPolyomino([
		[2, 1],
		[3, 1],
		[4, 1],
		[1, 2],
		[3, 2],
		[4, 2],
		[1, 3],
		[2, 3],
		[3, 3],
		[4, 3],
	]);
	const roomFaces = new Set(room.faces);
	for (const shape of Object.values(TetronimoShapes)) {
		const template = grid.getPolyomino(shape, 'doubleGrid');
		for (const options of [
			undefined,
			{ allowRotations: false, allowReflections: false },
			{ allowRotations: true, allowReflections: false },
			{ allowRotations: false, allowReflections: true },
		]) {
			const expected = [
				...grid.polyominos(shape, 'doubleGrid', options),
			].filter((placement) =>
				placement.faces.every((face) => roomFaces.has(face))
			);
			const actual = [...room.placementsForShape(template, options)];
			expect(actual.map(String).sort()).toEqual(
				expected.map(String).sort()
			);
		}
	}
});
