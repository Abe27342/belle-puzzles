import type { DualGraph, DualGraphTypes } from '../graph/index.js';
import type { PolyominoRooms } from '../polyomino-rooms.js';
import { createForceGetMap } from '../utils.js';
import type { GridType } from './ast.js';
import type { BoardFace, BoardGraphTypes } from './board.js';

type Room<G extends GridType> = readonly BoardFace<G>[];
type Link<G extends GridType> = DualGraphTypes<BoardGraphTypes<G>>['edge'];

export interface RoomEdge<G extends GridType> {
	readonly vertices: readonly [Room<G>, Room<G>];
	readonly crossings: Link<G>[];
}

/** Contract the cell graph by room, retaining every crossing on each shared boundary. */
export class RoomGraph<G extends GridType> {
	private readonly adjacency = createForceGetMap<
		Room<G>,
		Map<Room<G>, RoomEdge<G>>
	>();
	private readonly boundaries: RoomEdge<G>[] = [];

	constructor(
		partition: PolyominoRooms<BoardFace<G>>,
		dual: DualGraph<BoardGraphTypes<G>>
	) {
		for (const room of partition.rooms) {
			this.adjacency.set(room, new Map());
		}
		for (const link of dual.edges()) {
			const [u, v] = link.vertices;
			const a = partition.roomOf(u.primal);
			const b = partition.roomOf(v.primal);
			if (a === b) {
				continue;
			}
			const neighbors = this.adjacency.forceGet(a);
			let edge = neighbors.get(b);
			if (!edge) {
				edge = { vertices: [a, b], crossings: [] };
				this.boundaries.push(edge);
				neighbors.set(b, edge);
				this.adjacency.forceGet(b).set(a, edge);
			}
			edge.crossings.push(link);
		}
	}

	vertices() {
		return this.adjacency.keys();
	}
	edges() {
		return this.boundaries.values();
	}
	neighbors(room: Room<G>) {
		return this.adjacency.forceGet(room).keys();
	}
	incidentEdges(room: Room<G>) {
		return this.adjacency.forceGet(room).values();
	}
}
