import { expect, expectTypeOf, it } from 'vitest';
import {
	CartesianGridGraph,
	DualGraph,
	hexagonalTiling,
	LatticePatch,
	triangularTiling,
	type CartesianGraphTypes,
	type DualGraphTypes,
	type GridFace,
	type GridVertex,
	type LatticeFace,
	type LatticeGraphTypes,
} from '../lib/graph/index.js';
import type { TriangleRepresentative } from '../lib/lattice-address.js';

it('maps a Cartesian board to its interior without creating an exterior vertex', () => {
	const grid = CartesianGridGraph.rectangle({ faceWidth: 3, faceHeight: 3 });
	const dual = new DualGraph<CartesianGraphTypes>(grid);
	expect([...dual.vertices()]).toHaveLength(9);
	expect([...dual.edges()]).toHaveLength(12);
	expect([...dual.directedEdges()]).toHaveLength(24);
	expect([...dual.faces()]).toHaveLength(4);
	const corner = grid.getFace([0, 0]);
	const vertex = dual.getVertex(corner);
	expectTypeOf(vertex.primal).toEqualTypeOf<GridFace>();
	expect(vertex.primal).toBe(corner);
	expect([...vertex.neighbors()]).toHaveLength(2);
	expect(dual.getFace(grid.getVertex([0, 1]))).toBeUndefined();
	expect(dual.getEdge(corner.namedEdges.left)).toBeUndefined();
	expect(
		dual.getDirectedEdge(grid.getDirectedEdge([0, 0], [1, 0]))
	).toBeUndefined();
	expect(() => dual.getVertex(corner.up)).toThrow(/primal graph/);
});

it('crosses each border from right to left and preserves identity through inversion', () => {
	const grid = CartesianGridGraph.rectangle({ faceWidth: 2, faceHeight: 1 });
	const dual = new DualGraph<CartesianGraphTypes>(grid);
	const left = dual.getVertex(grid.getFace([0, 0]));
	const right = dual.getVertex(grid.getFace([1, 0]));
	const border = grid.getDirectedEdge([1, 0], [1, 1]);
	const [crossing] = left.outgoingEdges();
	expect(crossing).toBe(dual.getDirectedEdge(border));
	expect(crossing.primal).toBe(border);
	expect(crossing.from).toBe(left);
	expect(crossing.to).toBe(right);
	expect([...right.incomingEdges()][0]).toBe(crossing);
	expect(crossing.invert()).toBe(dual.getDirectedEdge(border.invert()));
	expect(crossing.invert().invert()).toBe(crossing);
	expect(crossing.toUndirected()).toBe(dual.getEdge(border.toUndirected()));
	expect(crossing.toUndirected()).toBe(crossing.invert().toUndirected());
	expect([...crossing.toUndirected().incidentFaces()]).toHaveLength(0);
});

it('walks clockwise around interior vertices and supports taking the restricted dual again', () => {
	const grid = CartesianGridGraph.rectangle({ faceWidth: 3, faceHeight: 3 });
	const dual = new DualGraph<CartesianGraphTypes>(grid);
	const center = dual.getVertex(grid.getFace([1, 1]));
	expect([...center.incidentFaces()]).toHaveLength(4);
	for (const face of dual.faces()) {
		expectTypeOf(face.primal).toEqualTypeOf<GridVertex>();
		expect(dual.getFace(face.primal)).toBe(face);
		expect([...face.neighbors()]).toHaveLength(2);
		const boundary = [...face.boundary()];
		expect(boundary).toHaveLength(4);
		for (const [i, step] of boundary.entries()) {
			expect(step.primal.to).toBe(face.primal);
			expect(step.to).toBe(boundary[(i + 1) % boundary.length].from);
			expect(
				[...step.toUndirected().incidentFaces()].includes(face)
			).toBe(true);
		}
	}
	const twice = new DualGraph<DualGraphTypes<CartesianGraphTypes>>(dual);
	expect([...twice.vertices()]).toHaveLength(4);
	expect([...twice.edges()]).toHaveLength(4);
	expect([...twice.faces()]).toHaveLength(1);
	expect([...twice.faces()][0].primal).toBe(center);
});

const ring = [
	[1, 0],
	[0, 1],
	[-1, 1],
	[-1, 0],
	[0, -1],
	[1, -1],
].map(([x, y]) => ({ x, y }));

it('does not fill a hole enclosed by a cycle of hexagons', () => {
	const patch = new LatticePatch(hexagonalTiling, ring);
	const dual = new DualGraph<LatticeGraphTypes>(patch);
	expect([...dual.vertices()]).toHaveLength(6);
	expect([...dual.edges()]).toHaveLength(6);
	expect([...dual.faces()]).toHaveLength(0);
	for (const vertex of dual.vertices()) {
		expect([...vertex.neighbors()]).toHaveLength(2);
		expect([...vertex.incidentFaces()]).toHaveLength(0);
	}
	const hole = patch.getFace({ x: 0, y: 0 });
	expect(() => dual.getVertex(hole)).toThrow(/primal graph/);
	for (const edge of hole.boundary()) {
		expect(dual.getEdge(edge.toUndirected())).toBeUndefined();
		expect(dual.getFace(edge.from)).toBeUndefined();
	}
});

it('creates triangular faces when the central hexagon is included', () => {
	const patch = new LatticePatch(hexagonalTiling, [...ring, { x: 0, y: 0 }]);
	const dual = new DualGraph<LatticeGraphTypes>(patch);
	expect([...dual.faces()]).toHaveLength(6);
	for (const face of dual.faces()) {
		expect([...face.incidentVertices()]).toHaveLength(3);
	}
});

it('distinguishes triangle representatives and excludes corner-only contacts', () => {
	const up = { x: 0, y: 0, representative: { up: true } };
	const down = { x: 0, y: 0, representative: { up: false } };
	const other = { x: 1, y: 0, representative: { up: true } };
	const patch = new LatticePatch(triangularTiling, [up, down, other]);
	const dual = new DualGraph<LatticeGraphTypes<TriangleRepresentative>>(
		patch
	);
	const first = dual.getVertex(patch.getFace(up));
	expectTypeOf(first.primal).toEqualTypeOf<
		LatticeFace<TriangleRepresentative>
	>();
	expect([...dual.vertices()]).toHaveLength(3);
	expect([...dual.edges()]).toHaveLength(2);
	expect([...first.neighbors()]).toHaveLength(1);
	expect([...first.neighbors()][0].primal).toBe(patch.getFace(down));
});
