import type { Board, BoardFace } from './board.js';

/** Each axis partitions the board into ordered, maximal lines. Holes split lines. */
export function sightLines<B extends Board>(board: B) {
	type Face = BoardFace<B['gridType']>;
	const faces: Face[] = [...board.graph.faces()];
	const [a, b] = board.graph.basis;
	const directions =
		board.gridType === 'square' ? [a, b] : [a, b, b.subtract(a)];
	const axes = directions.map((direction) => {
		const next = new Map<Face, Face>();
		const previous = new Map<Face, Face>();
		for (const face of faces) {
			const neighbor = face.exitEdge(direction).leftFace;
			if (neighbor.isInBounds()) {
				next.set(face, neighbor);
				previous.set(neighbor, face);
			}
		}
		return { next, previous };
	});

	function* walk(origin: Face, steps: ReadonlyMap<Face, Face>) {
		for (let face = steps.get(origin); face; face = steps.get(face)) {
			yield face;
		}
	}

	return {
		/** Lines grouped by axis, with starts in board order. */
		axes: axes.map(({ next, previous }) =>
			faces
				.filter((face) => !previous.has(face))
				.map((face) => [face, ...walk(face, next)])
		),
		/** Both directions on each axis, nearest first, excluding the origin. */
		*rays(origin: Face) {
			for (const { next, previous } of axes) {
				yield walk(origin, next);
				yield walk(origin, previous);
			}
		},
	};
}
