import type { BoardFace } from './board.js';

/** Other cells sharing at least one vertex, counting edge neighbors only once. */
export function vertexNeighbors(face: BoardFace): Set<BoardFace> {
	return face.vertexNeighbors();
}
