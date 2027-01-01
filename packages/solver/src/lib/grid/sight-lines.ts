import type { Board, BoardFace } from './board.js';

/** Each axis partitions the board into ordered, maximal lines. Holes split lines. */
export function sightLines(board: Board) {
	const faces = [...board.graph.faces()];
	const [a, b] = board.graph.basis;
	const directions =
		board.gridType === 'square' ? [a, b] : [a, b, b.subtract(a)];
	const axes = directions.map((direction) => {
		const next = new Map<BoardFace, BoardFace>();
		const previous = new Map<BoardFace, BoardFace>();
		for (const face of faces) {
			const neighbor = face.exitEdge(direction).leftFace;
			if (neighbor.isInBounds()) {
				next.set(face, neighbor);
				previous.set(neighbor, face);
			}
		}
		return { next, previous };
	});

	function* walk(
		origin: BoardFace,
		steps: ReadonlyMap<BoardFace, BoardFace>
	) {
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
		*rays(origin: BoardFace) {
			for (const { next, previous } of axes) {
				yield walk(origin, next);
				yield walk(origin, previous);
			}
		},
	};
}
