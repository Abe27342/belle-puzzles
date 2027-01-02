import { Direction, type GridFace } from '../graph/index.js';
import type { Bool, Solver } from 'z3-solver';

export function addNonTouchingConstraints(
	solver: Solver<string>,
	faces: Iterable<GridFace>,
	selected: (face: GridFace) => Bool<string>
) {
	for (const face of faces) {
		const occupied = selected(face);
		for (const direction of [
			Direction.E,
			Direction.S,
			Direction.SE,
			Direction.SW,
		]) {
			const neighbor = face.translate(direction);
			if (neighbor.isInBounds()) {
				solver.add(occupied.implies(selected(neighbor).not()));
			}
		}
	}
}
