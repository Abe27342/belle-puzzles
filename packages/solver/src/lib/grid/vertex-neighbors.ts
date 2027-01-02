import type { BoardFace } from './board.js';

/** Other cells sharing at least one vertex, counting edge neighbors only once. */
export function vertexNeighbors(face: BoardFace) {
	const neighbors = new Set<BoardFace>();
	for (const vertex of face.incidentVertices()) {
		for (const other of vertex.incidentFaces()) {
			if (other !== face) {
				neighbors.add(other);
			}
		}
	}
	return neighbors;
}
