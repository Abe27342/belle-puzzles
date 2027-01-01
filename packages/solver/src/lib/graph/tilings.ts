import type {
	LatticeAddress,
	TriangleRepresentative,
} from '../lattice-address.js';
import { PeriodicTiling } from './periodic-tiling.js';
import { Vector, type VectorLike } from './point.js';

/** Multiply the lattice coordinate column by the given rows, then add the orbit offset. */
function latticeTransform([[a, b], [c, d]]: readonly [VectorLike, VectorLike]) {
	return (
		{ x, y }: Pick<LatticeAddress, 'x' | 'y'>,
		[dx, dy]: VectorLike = Vector.zero
	) => ({
		x: a * x + b * y + dx,
		y: c * x + d * y + dy,
	});
}

/** A square's lattice address is the single-grid coordinate of its top-left corner. */
export const squareTiling = new PeriodicTiling({
	basis: [
		[2, 0],
		[0, 2],
	],
	fundamentalDomain: [
		{
			center: [1, 1],
			corners: [
				[0, 0],
				[2, 0],
				[2, 2],
				[0, 2],
			],
		},
	],
	representativeKey: () => 'square',
	symmetries: {
		rotationOrder: 4,
		rotate: latticeTransform([
			[0, 1],
			[-1, 0],
		]),
		reflect: latticeTransform([
			[-1, 0],
			[0, 1],
		]),
	},
});

// Hexagons and triangles share the same periods. Each column is the image
// of one period in that basis: a sixth turn sends a to a-b and b to a.
const rotate60 = latticeTransform([
	[1, 1],
	[-1, 0],
]);
const reflectAboutYAxis = latticeTransform([
	[-1, -1],
	[0, 1],
]);

/**
 * Hexagonal tiling with one face representative.
 *
 * @remarks
 * The first period moves right and the second moves down and right.
 * All six neighbors are translations of the same hexagon.
 *
 * @see [Basis vectors and fundamental domains](../../../periodic-tilings.svg)
 */
export const hexagonalTiling = new PeriodicTiling({
	basis: [
		[2, 0],
		[1, 3],
	],
	fundamentalDomain: [
		{
			center: [0, 0],
			corners: [
				[0, -2],
				[1, -1],
				[1, 1],
				[0, 2],
				[-1, 1],
				[-1, -1],
			],
		},
	],
	representativeKey: () => 'hexagon',
	symmetries: {
		rotationOrder: 6,
		rotate: rotate60,
		reflect: reflectAboutYAxis,
	},
});

/**
 * Triangular tiling with one representative of each orientation.
 *
 * @remarks
 * The periods are the same as in {@link hexagonalTiling}. At each pair of
 * lattice coordinates, the down triangle lies immediately to the right of
 * the up triangle. Translation alone cannot exchange them.
 *
 * @see [Basis vectors and fundamental domains](../../../periodic-tilings.svg)
 */
export const triangularTiling = new PeriodicTiling<TriangleRepresentative>({
	basis: [
		[2, 0],
		[1, 3],
	],
	fundamentalDomain: [
		{
			representative: { up: true },
			center: [0, 0],
			corners: [
				[0, -2],
				[1, 1],
				[-1, 1],
			],
		},
		{
			representative: { up: false },
			center: [1, -1],
			corners: [
				[0, -2],
				[2, -2],
				[1, 1],
			],
		},
	],
	representativeKey: ({ up }) => (up ? 'up' : 'down'),
	// Rotate about the top vertex of the origin up triangle. The same
	// linear action on periods now swaps orbits: up -> down, down -> up+a-b.
	symmetries: {
		rotationOrder: 6,
		rotate: (address) => ({
			...rotate60(
				address,
				address.representative.up ? Vector.zero : [1, -1]
			),
			representative: { up: !address.representative.up },
		}),
		// The vertical mirror fixes the origin up triangle and sends down to down-a.
		reflect: (address) => ({
			...reflectAboutYAxis(
				address,
				address.representative.up ? Vector.zero : [-1, 0]
			),
			representative: address.representative,
		}),
	},
});
