import { expect, expectTypeOf, it } from 'vitest';
import {
	PeriodicTiling,
	type FundamentalDomainTile,
	type Translated,
	type TileVertex,
} from '../lib/graph/periodic-tiling.js';
import { Vector } from '../lib/graph/point.js';
import { hexagonalTiling, triangularTiling } from '../lib/graph/tilings.js';
import type {
	LatticeAddress,
	TriangleRepresentative,
} from '../lib/lattice-address.js';

const square: FundamentalDomainTile = {
	center: [0, 0],
	corners: [
		[-1, -1],
		[1, -1],
		[1, 1],
		[-1, 1],
	],
};
const squareTiling = new PeriodicTiling({
	basis: [
		[2, 0],
		[0, 2],
	],
	fundamentalDomain: [square],
	representativeKey: () => 'square',
});

// The four Cairo pentagons are rotations, not translates, of each other.
const cairoTiling = new PeriodicTiling<string>({
	basis: [
		[6, 6],
		[-6, 6],
	],
	fundamentalDomain: [
		{
			representative: 'east',
			center: [2, 0],
			corners: [
				[3, -3],
				[5, 0],
				[3, 3],
				[0, 1],
				[0, -1],
			],
		},
		{
			representative: 'south',
			center: [0, 3],
			corners: [
				[3, 3],
				[1, 6],
				[-1, 6],
				[-3, 3],
				[0, 1],
			],
		},
		{
			representative: 'west',
			center: [-2, 0],
			corners: [
				[-3, 3],
				[-5, 0],
				[-3, -3],
				[0, -1],
				[0, 1],
			],
		},
		{
			representative: 'north',
			center: [0, -3],
			corners: [
				[-3, -3],
				[-1, -6],
				[1, -6],
				[3, -3],
				[0, -1],
			],
		},
	],
	representativeKey: (representative) => representative,
});

it('distinguishes four neighbors even with one square face orbit', () => {
	const [face] = squareTiling.faces;
	expect(squareTiling.vertices).toHaveLength(1);
	expect(squareTiling.edges).toHaveLength(2);
	const neighbors = face.boundary.map(({ representative, offset }) => {
		expect(representative.leftFace.representative).toBe(face);
		const { dx, dy } = offset.add(representative.leftFace.offset);
		return [dx, dy];
	});
	expect(neighbors).toEqual([
		[0, -1],
		[1, 0],
		[0, 1],
		[-1, 0],
	]);
});

it('reuses corner placements and both traversals along a square boundary', () => {
	const [top, right, bottom, left] = squareTiling.faces[0].boundary;
	expect(top.representative.to).toBe(right.representative.from);
	expect(top.representative.from).not.toBe(top.representative.to);
	expect(top.representative.from.representative).toBe(
		top.representative.to.representative
	);
	expect(bottom.representative).toBe(top.representative.inverse);
	expect(left.representative).toBe(right.representative.inverse);
});

it('recognizes translated corners on either side of a skew basis with negative determinant', () => {
	const skew = new PeriodicTiling({
		basis: [
			[2, 4],
			[4, 0],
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
		representativeKey: () => 'parallelogram',
	});
	expect(skew.vertices).toHaveLength(1);
	expect(skew.edges).toHaveLength(2);
	const [top, right, bottom, left] = skew.faces[0].boundary;
	expect(bottom.representative).toBe(top.representative.inverse);
	expect(bottom.offset.equals([1, 0])).toBe(true);
	expect(left.representative).toBe(right.representative.inverse);
	expect(left.offset.equals([0, -1])).toBe(true);
	checkIncidences(skew);
});

it('distinguishes orientation from translation in triangular addresses', () => {
	const up = { x: -3, y: 5, representative: { up: true } };
	const face = triangularTiling.representative(up);
	const neighbors = face.boundary.map(({ representative, offset }) => {
		const left = representative.leftFace;
		return triangularTiling.translateLattice(
			left.representative.address,
			new Vector(up.x, up.y).add(offset).add(left.offset)
		);
	});
	expect(neighbors).toEqual([
		{ x: -3, y: 5, representative: { up: false } },
		{ x: -4, y: 6, representative: { up: false } },
		{ x: -4, y: 5, representative: { up: false } },
	]);
	expect(
		triangularTiling
			.center(neighbors[0])
			.subtract(triangularTiling.center(up))
	).toEqual(new Vector(1, -1));
	expectTypeOf(neighbors).toEqualTypeOf<
		LatticeAddress<TriangleRepresentative>[]
	>();
	expectTypeOf(hexagonalTiling.translateLattice)
		.parameter(0)
		.toEqualTypeOf<LatticeAddress>();
});

function checkIncidences<R>(tiling: PeriodicTiling<R>) {
	function position(vertex: Translated<TileVertex<R>>, offset: Vector) {
		return vertex.representative.point.add(
			tiling.displacement(offset.add(vertex.offset))
		);
	}
	const traversals = new Set(tiling.directedEdges);
	for (const edge of tiling.edges) {
		const traversal = edge.asDirectedEdge();
		expect(traversal.edge).toBe(edge);
		expect(traversal.inverse.edge).toBe(edge);
		expect(traversals.delete(traversal)).toBe(true);
		expect(traversals.delete(traversal.inverse)).toBe(true);
	}
	expect(traversals.size).toBe(0);
	for (const face of tiling.faces) {
		for (const [
			i,
			{ representative: edge, offset },
		] of face.boundary.entries()) {
			const next = face.boundary[(i + 1) % face.boundary.length];
			expect(position(edge.to, offset)).toEqual(
				position(next.representative.from, next.offset)
			);
			expect(edge.rightFace.representative).toBe(face);
			expect(edge.rightFace.offset.add(offset).equals(Vector.zero)).toBe(
				true
			);
			expect(edge.inverse.inverse).toBe(edge);
			expect(edge.inverse.edge).toBe(edge.edge);
			expect(edge.inverse.from).toBe(edge.to);
			expect(edge.inverse.rightFace).toBe(edge.leftFace);
		}
	}
	for (const vertex of tiling.vertices) {
		for (const { representative, offset } of vertex.outgoingEdges) {
			expect(representative.from.representative).toBe(vertex);
			expect(position(representative.from, offset)).toEqual(vertex.point);
		}
	}
}

it('closes translated boundaries and vertex stars across period seams', () => {
	checkIncidences(squareTiling);
	checkIncidences(hexagonalTiling);
	checkIncidences(triangularTiling);
	checkIncidences(cairoTiling);
	expect(hexagonalTiling.vertices.map((v) => v.outgoingEdges.length)).toEqual(
		[3, 3]
	);
	expect(
		triangularTiling.vertices.map((v) => v.outgoingEdges.length)
	).toEqual([6]);
	expect(
		cairoTiling.vertices.map((v) => v.outgoingEdges.length).sort()
	).toEqual([3, 3, 3, 3, 4, 4]);
	expect(cairoTiling.edges).toHaveLength(10);
});

it('rejects periods that cover each point more than once despite matching every edge', () => {
	expect(
		() =>
			new PeriodicTiling({
				basis: [
					[1, 0],
					[0, 2],
				],
				fundamentalDomain: [square],
				representativeKey: () => 'square',
			})
	).toThrow(/area/);
});

it('rejects singular periods, unpaired segments and ambiguous reverse matches', () => {
	function compile(
		basis: readonly [Vector, Vector],
		tiles: FundamentalDomainTile[]
	) {
		return new PeriodicTiling({
			basis,
			fundamentalDomain: tiles,
			representativeKey: () => 'square',
		});
	}
	expect(() =>
		compile([new Vector(1, 0), new Vector(-2, 0)], [square])
	).toThrow(/independent/);
	expect(() =>
		compile([new Vector(2, 0), new Vector(0, 3)], [square])
	).toThrow(/reverse edge/);
	expect(
		() =>
			new PeriodicTiling<number>({
				basis: [
					[2, 0],
					[0, 2],
				],
				fundamentalDomain: [0, 1].map((representative) => ({
					...square,
					representative,
				})),
				representativeKey: (representative) => String(representative),
			})
	).toThrow(/reverse edge/);
});
