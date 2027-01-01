import type { TriangleRepresentative } from '../lattice-address.js';
import { PeriodicTiling } from './periodic-tiling.js';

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
		rotate: ({ x, y }) => ({ x: y, y: -x }),
		reflect: ({ x, y }) => ({ x: -x, y }),
	},
});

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
	// A counterclockwise sixth turn maps the periods a,b to a-b,a.
	symmetries: {
		rotationOrder: 6,
		rotate: ({ x, y }) => ({ x: x + y, y: -x }),
		reflect: ({ x, y }) => ({ x: -x - y, y }),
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
		rotate: ({ x, y, representative: { up } }) => ({
			x: x + y + (up ? 0 : 1),
			y: -x - (up ? 0 : 1),
			representative: { up: !up },
		}),
		reflect: ({ x, y, representative }) => ({
			x: -x - y - (representative.up ? 0 : 1),
			y,
			representative,
		}),
	},
});
