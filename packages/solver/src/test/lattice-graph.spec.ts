import { expect, expectTypeOf, it, vi } from 'vitest';
import {
	hexagonalTiling,
	LatticePatch,
	PeriodicTiling,
	squareTiling,
	triangularTiling,
	Vector,
} from '../lib/graph/index.js';
import { vertexNeighbors } from '../lib/grid/vertex-neighbors.js';
import type {
	LatticeAddress,
	TriangleRepresentative,
} from '../lib/lattice-address.js';

const origin = { x: 0, y: 0 };

it('orders the complete ring clockwise without closing holes or clipping edges', () => {
	const patch = new LatticePatch(squareTiling, [
		origin,
		{ x: 1, y: 1 },
		{ x: 0, y: 1 },
	]);
	const ring = patch.getFace(origin).getNeighborRing();
	expect(ring.map(({ address: { x, y } }) => [x, y])).toEqual([
		[-1, -1],
		[0, -1],
		[1, -1],
		[1, 0],
		[1, 1],
		[0, 1],
		[-1, 1],
		[-1, 0],
	]);
	expect(ring.filter((face) => face.isInBounds())).toEqual([
		patch.getFace({ x: 1, y: 1 }),
		patch.getFace({ x: 0, y: 1 }),
	]);
});

it('enumerates unordered neighbors and pairs around a hole without sorting angles', () => {
	const patch = new LatticePatch(squareTiling, [
		origin,
		{ x: 1, y: 0 },
		{ x: 0, y: 1 },
		{ x: 2, y: 2 },
	]);
	const [corner, east, south] = patch.faces();
	const hole = patch.getFace({ x: 1, y: 1 });
	expect(corner.getNeighborRing()).toContain(hole);
	const angle = vi.spyOn(Math, 'atan2');
	try {
		expect(vertexNeighbors(corner)).toEqual(new Set([east, south]));
		expect([...patch.adjacentFacePairs('edge')]).toEqual([
			[corner, east],
			[corner, south],
		]);
		const pairs = [...patch.adjacentFacePairs('vertex')];
		expect(pairs).toHaveLength(3);
		expect(pairs).toEqual(
			expect.arrayContaining([
				[corner, east],
				[corner, south],
				[east, south],
			])
		);
		expect(angle).not.toHaveBeenCalled();
	} finally {
		angle.mockRestore();
	}
});

it('deduplicates neighbors shared by multiple vertices on other lattices', () => {
	const hex = new LatticePatch(hexagonalTiling, [origin]).getFace(origin);
	const up = { ...origin, representative: { up: true } };
	const triangle = new LatticePatch(triangularTiling, [up]).getFace(up);
	expect(hex.getNeighborRing()).toHaveLength(6);
	expect(triangle.getNeighborRing()).toHaveLength(12);
});

it('interns sets of patch faces including holes and out-of-bounds translations', () => {
	const patch = new LatticePatch(hexagonalTiling, [origin, { x: 2, y: 0 }]);
	const [left, right] = patch.faces();
	const hole = patch.getFace({ x: 1, y: 0 });
	const pair = patch.polyomino([left, hole]);
	const shifted = pair.translateLattice(new Vector(1, 0));
	expect(shifted).toBe(patch.polyomino([right, hole]));
	expect(shifted.isInBounds()).toBe(false);
	expect(pair.intersect(shifted)).toBe(patch.polyomino([hole]));
	expect(pair.union(shifted)).toBe(patch.polyomino([right, hole, left]));
	expect([...patch.polyomino().placementsForShape(pair)]).toEqual([]);
	expect(() => patch.polyomino([left, left])).toThrow(/unique/);
	const other = new LatticePatch(hexagonalTiling, [origin]);
	expect(() => patch.polyomino([other.getFace(origin)])).toThrow(
		/different patch/
	);
});

it('enumerates both handednesses of an asymmetric hexagonal shape independently', () => {
	const addresses = [];
	for (let y = -3; y <= 3; y++) {
		for (let x = -3; x <= 3; x++) {
			addresses.push({ x, y });
		}
	}
	const patch = new LatticePatch(hexagonalTiling, addresses);
	const hub = patch.getFace(origin);
	const shape = patch.polyomino([
		hub,
		patch.getFace({ x: -1, y: 0 }),
		patch.getFace({ x: 1, y: 0 }),
		patch.getFace({ x: -1, y: 1 }),
	]);
	for (const [allowRotations, allowReflections, count] of [
		[false, false, 1],
		[false, true, 2],
		[true, false, 6],
		[true, true, 12],
	] as const) {
		const placements = [
			...patch.polyomino().placementsForShape(shape, {
				allowRotations,
				allowReflections,
			}),
		].filter(
			(p) =>
				p.has(hub) &&
				[...hub.neighbors()].filter((f) => p.has(f)).length === 3
		);
		expect(placements).toHaveLength(count);
		expect(new Set(placements).size).toBe(count);
	}
});

it('swaps triangle orbits only on rotation and places a rhombus once per shared edge', () => {
	const addresses = [];
	for (let y = -1; y <= 1; y++) {
		for (let x = -1; x <= 1; x++) {
			for (const up of [true, false]) {
				if (up || x !== 1 || y !== 0) {
					addresses.push({ x, y, representative: { up } });
				}
			}
		}
	}
	const patch = new LatticePatch(triangularTiling, addresses);
	const up = patch.getFace({ ...origin, representative: { up: true } });
	const down = patch.getFace({ ...origin, representative: { up: false } });
	const single = patch.polyomino([up]);
	expect(single.rotate()).toBe(patch.polyomino([down]));
	expect(single.flip()).toBe(single);
	const region = patch.polyomino();
	expect([
		...region.placementsForShape(single, {
			allowRotations: false,
			allowReflections: true,
		}),
	]).toHaveLength(9);
	expect([...region.placementsForShape(single)]).toHaveLength(17);
	const shape = patch.polyomino([up, down]);
	const expected = new Set(
		[...patch.edges()]
			.map((edge) => edge.incidentFaces())
			.filter((faces) => faces.length === 2)
			.map((faces) => patch.polyomino(faces))
	);
	const actual = [...region.placementsForShape(shape)];
	expect(actual).toHaveLength(expected.size);
	expect(new Set(actual)).toEqual(expected);
});

it('only translates shapes on tilings without declared symmetries', () => {
	const tiling = new PeriodicTiling({
		basis: [
			[4, 0],
			[0, 2],
		],
		representativeKey: () => 'rectangle',
		fundamentalDomain: [
			{
				center: [2, 1],
				corners: [
					[0, 0],
					[4, 0],
					[4, 2],
					[0, 2],
				],
			},
		],
	});
	const patch = new LatticePatch(tiling, [
		origin,
		{ x: 1, y: 0 },
		{ x: 2, y: 0 },
		{ x: 0, y: 1 },
	]);
	const [a, b, c] = patch.faces();
	const pair = patch.polyomino([a, b]);
	expect([...patch.polyomino().placementsForShape(pair)]).toEqual([
		pair,
		patch.polyomino([b, c]),
	]);
	expect(() => pair.rotate()).toThrow(/rotations/);
	expect(() => pair.flip()).toThrow(/reflections/);
});

it('places square centers and clockwise corners in doubled coordinates', () => {
	const patch = new LatticePatch(squareTiling, [origin, { x: 1, y: 0 }]);
	const first = patch.getFace(origin);
	const second = first.translateLattice(new Vector(1, 0));
	expect([...second.center]).toEqual([3, 1]);
	expect(Array.from(second.incidentVertices(), (v) => [...v.point])).toEqual([
		[2, 0],
		[4, 0],
		[4, 2],
		[2, 2],
	]);
	expect([...first.boundary()][1].leftFace).toBe(second);
});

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
	expect(face.address).toEqual(up);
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
});

it('commutes translation with inversion and endpoint lookup, even outside the patch', () => {
	const patch = new LatticePatch(hexagonalTiling, [origin]);
	const face = patch.getFace(origin);
	const a = new Vector(-7, 4);
	const b = new Vector(3, -9);
	expect(face.translateLattice(Vector.zero)).toBe(face);
	expect(face.translateLattice(a).translateLattice(b)).toBe(
		face.translateLattice(a.add(b))
	);
	expect(face.translateLattice(a).center.equals([-10, 12])).toBe(true);
	for (const edge of face.boundary()) {
		const moved = edge.translateLattice(a);
		expect(moved.rightFace).toBe(face.translateLattice(a));
		expect(moved.invert()).toBe(edge.invert().translateLattice(a));
		expect(moved.from).toBe(edge.from.translateLattice(a));
		expect(moved.toUndirected()).toBe(
			edge.toUndirected().translateLattice(a)
		);
		expect(moved.isInBounds()).toBe(false);
		expect(moved.from.isInBounds()).toBe(false);
		expect(moved.translateLattice(a.negate())).toBe(edge);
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

function checkGraph<R>(graph: LatticePatch<R>) {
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

it('keeps a hole out of the patch even when visited first', () => {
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
	for (const edge of hole.boundary()) {
		expect(edge.isInBounds()).toBe(true);
		expect(edge.toUndirected().incidentFaces()).toHaveLength(1);
		expect([...edge.from.incidentFaces()]).toHaveLength(2);
	}
	expect([...patch.faces()].map((face) => face.address)).toEqual(ring);
	expect([...patch.vertices()]).toHaveLength(24);
	expect([...patch.edges()]).toHaveLength(30);
	for (const face of patch.faces()) {
		const adjacent = [...face.neighbors()];
		expect(adjacent).toHaveLength(2);
		expect(adjacent.includes(hole)).toBe(false);
	}
	checkGraph(patch);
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
	expect(neighbor).toBe(patch.getFace(right));
	expect(border.incidentFaces()[0]).toBe(neighbor);
	expect(border.incidentFaces()[1]).toBe(center);
	expect(east.to).toBe(south.from);
	expect([...east.to.incidentFaces()]).toHaveLength(3);
	expect([...neighbor.neighbors()]).toHaveLength(1);
	expect([...neighbor.neighbors()][0]).toBe(center);
	expect([...patch.edges()]).toHaveLength(10);
});

it('keeps membership and face coordinates independent of the input address object', () => {
	const address = { x: 1, y: 0 };
	const patch = new LatticePatch(hexagonalTiling, [address]);
	address.x = 2;
	const [face] = patch.faces();
	expect(face.address).toEqual({ x: 1, y: 0 });
	expect(face.isInBounds()).toBe(true);
	expect(patch.getFace(address).isInBounds()).toBe(false);
});

it('requires integer addresses and translations even outside the patch', () => {
	const fractional = { x: 0.5, y: 1 };
	expect(() => new LatticePatch(hexagonalTiling, [fractional])).toThrow(
		/integer lattice/
	);
	const patch = new LatticePatch(hexagonalTiling, []);
	expect(() => patch.getFace(fractional)).toThrow(/integer lattice/);
	expect(() =>
		patch.getFace(origin).translateLattice(new Vector(0, 0.5))
	).toThrow(/integer lattice/);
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
});
