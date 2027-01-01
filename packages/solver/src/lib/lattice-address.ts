import type { Vector } from './graph/point.js';

export function assertLatticeOffset(offset: Vector) {
	if (!Number.isSafeInteger(offset.dx) || !Number.isSafeInteger(offset.dy)) {
		throw new Error(
			`Expected integer lattice coordinates, received ${offset}.`
		);
	}
}

/**
 * Identifies a cell in a periodic tiling by translating a representative cell.
 * If `a` and `b` form a basis for the tiling's translation lattice, the address
 * tells us to move that cell by `x * a + y * b`. Thus `x` and `y` count steps
 * along the basis vectors, not necessarily horizontal and vertical distances.
 *
 * - On a square grid with steps right and down, `{ x: 2, y: 1 }` means two
 *   cells right and one down from the origin.
 * - On our hexagonal grid, the same address means two steps right and one
 *   down-right. Every hexagon is a translation of the origin hexagon, so
 *   here too we omit `representative`.
 * - On a triangular grid, no translation turns an upward-pointing triangle
 *   into a downward-pointing one. We need one representative of each kind
 *   in the fundamental domain. `{ x: 0, y: 0, representative: { up: true } }`
 *   selects the upward triangle at the origin; changing `up` to `false`
 *   selects its neighbor immediately to the right.
 */
export type LatticeAddress<TRepresentative = never> = {
	x: number;
	y: number;
} & ([TRepresentative] extends [never]
	? { representative?: never }
	: { representative: TRepresentative });

export interface TriangleRepresentative {
	up: boolean;
}
