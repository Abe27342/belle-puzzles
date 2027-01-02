import type { CartesianGridGraph, GridFace } from '../graph/index.js';
import type { Bool, Solver } from 'z3-solver';

export function addNonTouchingConstraints(
	solver: Solver<string>,
	grid: CartesianGridGraph,
	selected: (face: GridFace) => Bool<string>
) {
	for (const [a, b] of grid.adjacentFacePairs('vertex')) {
		solver.add(selected(a).implies(selected(b).not()));
	}
}
