import { expect, expectTypeOf, it, vi } from 'vitest';
import {
	hexagonalTiling,
	LatticePatch,
	PeriodicTiling,
	triangularTiling,
	Vector,
	type ConcreteGraphTypes,
	type PlanarGraph,
} from '../lib/graph/index.js';
import type {
	LatticeAddress,
	TriangleRepresentative,
} from '../lib/lattice-address.js';

const origin = { x: 0, y: 0 };

it('waits for inversion before resolving the opposite traversal', () => {
	const first = hexagonalTiling.faces[0].boundary[0].representative;
	const inverse = vi.spyOn(first, 'inverse', 'get');
	try {
		const patch = new LatticePatch(hexagonalTiling, [origin]);
		const [edge] = patch.getFace(origin).boundary();
		expect(edge.from.isInBounds()).toBe(true);
		expect(inverse).not.toHaveBeenCalled();
		const opposite = edge.invert();
		expect(inverse).toHaveBeenCalledTimes(1);
		expect(opposite.invert()).toBe(edge);
		expect(edge.invert()).toBe(opposite);
	} finally {
		inverse.mockRestore();
	}
});

it('resolves both orientations at one address without adding the missing face to the patch', () => {
	const up = { x: -3, y: 5, representative: { up: true } };
	const patch = new LatticePatch(triangularTiling, [up]);
	const face = patch.getFace({ ...up, representative: { up: true } });
	expectTypeOf(face.address).toEqualTypeOf<
		LatticeAddress<TriangleRepresentative>
	>();
	expect(face.address).toBe(up);
	const [edge] = face.boundary();
	const down = edge.leftFace;
	expect(down.address).toEqual({
		x: -3,
		y: 5,
		representative: { up: false },
	});
	expect(down.isInBounds()).toBe(false);
	expect(edge.rightFace).toBe(face);
	expect(edge.invert().rightFace).toBe(down);
	expect([...down.boundary()].find((e) => e.leftFace === face)).toBe(
		edge.invert()
	);
	expect(edge.to).toBe(edge.invert().from);
	expect(edge.toUndirected()).toBe(edge.invert().toUndirected());
	expect([...patch.faces()]).toHaveLength(1);
	expect([...patch.vertices()]).toHaveLength(3);
	expect([...patch.edges()]).toHaveLength(3);
	expect([...face.neighbors()]).toHaveLength(0);
	expect([...patch.adjacency.edges()]).toHaveLength(0);
});

it('commutes translation with inversion and endpoint lookup, even outside the patch', () => {
	const patch = new LatticePatch(hexagonalTiling, [origin]);
	const face = patch.getFace(origin);
	const a = new Vector(-7, 4);
	const b = new Vector(3, -9);
	expect(face.translate(Vector.zero)).toBe(face);
	expect(face.translate(a).translate(b)).toBe(face.translate(a.add(b)));
	expect(face.translate(a).center.equals([-10, 12])).toBe(true);
	for (const edge of face.boundary()) {
		const moved = edge.translate(a);
		expect(moved.rightFace).toBe(face.translate(a));
		expect(moved.invert()).toBe(edge.invert().translate(a));
		expect(moved.from).toBe(edge.from.translate(a));
		expect(moved.toUndirected()).toBe(edge.toUndirected().translate(a));
		expect(moved.isInBounds()).toBe(false);
		expect(moved.from.isInBounds()).toBe(false);
		expect(moved.translate(a.negate())).toBe(edge);
	}
});

it('finds a complete vertex star before enumerating the patch', () => {
	const addresses = [];
	for (const x of [-1, 0, 1]) {
		for (const y of [-1, 0, 1]) {
			for (const up of [true, false]) {
				addresses.push({ x, y, representative: { up } });
			}
		}
	}
	const patch = new LatticePatch(triangularTiling, addresses);
	const face = patch.getFace({ ...origin, representative: { up: true } });
	const [vertex] = face.incidentVertices();
	const incident = new Set(vertex.incidentFaces());
	expect(incident.size).toBe(6);
	expect(new Set(vertex.incidentEdges()).size).toBe(6);
	for (const neighbor of incident) {
		expect([...neighbor.incidentVertices()].includes(vertex)).toBe(true);
	}
});

function checkGraph<T extends ConcreteGraphTypes<T>>(graph: PlanarGraph<T>) {
	const vertices = new Set(graph.vertices());
	const edges = new Set(graph.edges());
	const directions = new Set(graph.directedEdges());
	expect(directions.size).toBe(2 * edges.size);
	for (const vertex of vertices) {
		for (const edge of vertex.outgoingEdges()) {
			expect(edge.from).toBe(vertex);
			expect(vertices.has(edge.to)).toBe(true);
			expect(directions.has(edge)).toBe(true);
			expect(edges.has(edge.toUndirected())).toBe(true);
			expect(edge.invert().invert()).toBe(edge);
			expect(edge.invert().toUndirected()).toBe(edge.toUndirected());
			expect([...edge.to.incomingEdges()].includes(edge)).toBe(true);
		}
	}
}

it('keeps a hole out of both graphs even when visited first', () => {
	const ring = [
		[1, 0],
		[0, 1],
		[-1, 1],
		[-1, 0],
		[0, -1],
		[1, -1],
	].map(([x, y]) => ({ x, y }));
	const patch = new LatticePatch(hexagonalTiling, ring);
	const hole = patch.getFace(origin);
	expect(hole.isInBounds()).toBe(false);
	expect(() => patch.adjacency.getVertex(hole)).toThrow(
		/in this lattice patch/
	);
	for (const edge of hole.boundary()) {
		expect(edge.isInBounds()).toBe(true);
		expect(edge.toUndirected().incidentFaces()).toHaveLength(1);
		expect([...edge.from.incidentFaces()]).toHaveLength(2);
	}
	expect([...patch.faces()].map((face) => face.address)).toEqual(ring);
	expect([...patch.vertices()]).toHaveLength(24);
	expect([...patch.edges()]).toHaveLength(30);
	expect([...patch.adjacency.vertices()]).toHaveLength(6);
	expect([...patch.adjacency.edges()]).toHaveLength(6);
	for (const face of patch.faces()) {
		const vertex = patch.adjacency.getVertex(face);
		const adjacent = [...vertex.neighbors()];
		expect(adjacent).toHaveLength(2);
		for (const [i, neighbor] of [...face.neighbors()].entries()) {
			expect(adjacent[i].face).toBe(neighbor);
		}
	}
	checkGraph(patch);
	checkGraph(patch.adjacency);
});

it('orders shared borders by input, not discovery, and excludes corner-only contacts', () => {
	const tiling = new PeriodicTiling({
		basis: [
			[4, 0],
			[2, 4],
		],
		fundamentalDomain: [
			{
				center: [0, 0],
				corners: [
					[-3, -2],
					[1, -2],
					[3, 2],
					[-1, 2],
				],
			},
		],
		representativeKey: () => 'skew',
	});
	const bottom = { x: 0, y: 1 };
	const right = { x: 1, y: 0 };
	const patch = new LatticePatch(tiling, [bottom, right, origin]);
	const center = patch.getFace(origin);
	const [, east, south] = center.boundary();
	const border = east.toUndirected();
	const neighbor = east.leftFace;
	expect(neighbor.address).toBe(right);
	expect(border.incidentFaces()[0]).toBe(neighbor);
	expect(border.incidentFaces()[1]).toBe(center);
	expect(east.to).toBe(south.from);
	expect([...east.to.incidentFaces()]).toHaveLength(3);
	expect([...patch.adjacency.edges()]).toHaveLength(2);
	const [link] = patch.adjacency.getVertex(center).outgoingEdges();
	expect(link.border).toBe(east);
	expect(link.invert().border).toBe(east.invert());
	expect(link.toUndirected().vertices[0]).toBe(link.to);
	expect([...neighbor.neighbors()]).toHaveLength(1);
	expect([...patch.edges()]).toHaveLength(10);
});

it('requires integer addresses and translations even outside the patch', () => {
	const fractional = { x: 0.5, y: 1 };
	expect(() => new LatticePatch(hexagonalTiling, [fractional])).toThrow(
		/integer lattice/
	);
	const patch = new LatticePatch(hexagonalTiling, []);
	expect(() => patch.getFace(fractional)).toThrow(/integer lattice/);
	expect(() => patch.getFace(origin).translate(new Vector(0, 0.5))).toThrow(
		/integer lattice/
	);
	expect([...patch.faces()]).toHaveLength(0);
});

it('rejects duplicate addresses by value and keeps identities local to a patch', () => {
	const up = { ...origin, representative: { up: true } };
	expect(
		() =>
			new LatticePatch(triangularTiling, [
				up,
				{ ...origin, representative: { up: true } },
			])
	).toThrow(/Duplicate lattice address/);
	const first = new LatticePatch(hexagonalTiling, [origin]);
	const second = new LatticePatch(hexagonalTiling, [origin]);
	expect(first.getFace(origin)).not.toBe(second.getFace(origin));
	expect(() => first.adjacency.getVertex(second.getFace(origin))).toThrow(
		/in this lattice patch/
	);
});
