import {
	ensureNonEmpty,
	type Bool,
	type CartesianGridGraph,
	type CellValueModel,
	type ContextExtended,
	type GridFace,
	type Solver,
} from '../index.js';

export function readInventory(text: string, name: string, defaults: string[]) {
	const [first, ...rows] = text.trim().split(/\r?\n/);
	const prefix = `${name}:`;
	if (!first.toLowerCase().startsWith(prefix)) {
		return { grid: text, pieces: defaults };
	}
	const inventory = first.slice(prefix.length).trim();
	if (!inventory) {
		throw new Error(`Empty ${name} inventory.`);
	}
	return { grid: rows.join('\n').trim(), pieces: inventory.split(/\s+/) };
}

type Shape = ReturnType<CartesianGridGraph['polyomino']>;

/** Only cell values are solution keys. Each distinct placement has one
 * selector, even when the inventory calls for multiple copies. */
export function addPiecePlacementConstraints(
	context: ContextExtended<string>,
	solver: Solver<string>,
	grid: CartesianGridGraph,
	{ variables }: CellValueModel<0 | 1>,
	pieces: Shape[],
	contact: 'edges' | 'vertices'
) {
	const board = grid.polyomino(variables.keys());
	const counts = new Map<Shape, number>();
	for (const piece of pieces) {
		counts.set(piece, (counts.get(piece) ?? 0) + 1);
	}
	const covering = new Map<GridFace, Bool<string>[]>();
	for (const face of variables.keys()) {
		covering.set(face, []);
	}

	for (const [shape, count] of counts) {
		const placements = context.bools(board.placementsForShape(shape));
		solver.add(context.Exactly([...placements.values()], count));
		for (const [placement, selected] of placements) {
			for (const face of placement.faces) {
				covering.get(face)!.push(selected);
			}
		}
	}
	for (const [face, choices] of covering) {
		solver.add(
			context.Exactly([...choices, variables.forceGet(face).eq(0)], 1)
		);
	}

	// A piece spanning both sides of an edge (or several cells at a
	// vertex) counts just once. Two distinct pieces may not meet there.
	const boundaries = contact === 'edges' ? grid.edges() : grid.vertices();
	for (const boundary of boundaries) {
		const touching = new Set<Bool<string>>();
		for (const face of boundary.incidentFaces()) {
			for (const choice of covering.get(face) ?? []) {
				touching.add(choice);
			}
		}
		if (touching.size > 1) {
			solver.add(context.AtMost(ensureNonEmpty([...touching]), 1));
		}
	}
}
