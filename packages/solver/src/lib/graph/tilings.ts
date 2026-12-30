import type { TriangleRepresentative } from '../lattice-address.js';
import { PeriodicTiling } from './periodic-tiling.js';

/** Integer embedding with the second period pointing down and right. */
export const hexagonalTiling = new PeriodicTiling({
	basis: [
		[2, 0],
		[1, 3],
	],
	fundamentalDomain: [
		{
			address: { x: 0, y: 0 },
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

/** Each up triangle is paired with the down triangle immediately to its right. */
export const triangularTiling = new PeriodicTiling<TriangleRepresentative>({
	basis: [
		[2, 0],
		[1, 3],
	],
	fundamentalDomain: [
		{
			address: { x: 0, y: 0, representative: { up: true } },
			center: [0, 0],
			corners: [
				[0, -2],
				[1, 1],
				[-1, 1],
			],
		},
		{
			address: { x: 0, y: 0, representative: { up: false } },
			center: [1, -1],
			corners: [
				[0, -2],
				[2, -2],
				[1, 1],
			],
		},
	],
	representativeKey: ({ representative }) =>
		representative.up ? 'up' : 'down',
});
