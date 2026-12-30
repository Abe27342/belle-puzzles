import type { TriangleRepresentative } from '../lattice-address.js';
import { PeriodicTiling } from './periodic-tiling.js';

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
});
