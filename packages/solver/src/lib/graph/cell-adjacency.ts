import { getOrCreate } from '../utils.js';
import type { DirectedEdge, Edge, PlanarGraph, Vertex } from './grid.js';
import type {
	LatticeDirectedEdge,
	LatticeEdge,
	LatticeFace,
	LatticePatch,
} from './lattice-graph.js';
import type { Point } from './point.js';

export interface CellGraphTypes<R = never> {
	coord: Point;
	vertex: CellVertex<R>;
	edge: CellEdge<R>;
	directedEdge: DirectedCellEdge<R>;
	face: never;
}

/** A vertex at the center of one included face. */
export interface CellVertex<R = never> extends Vertex<CellGraphTypes<R>> {
	readonly face: LatticeFace<R>;
}

/** An adjacency between cells sharing a border, not just a corner. */
export interface CellEdge<R = never> extends Edge<CellGraphTypes<R>> {
	readonly border: LatticeEdge<R>;
}

/** A crossing of a directed border from its right face to its left face. */
export interface DirectedCellEdge<R = never>
	extends DirectedEdge<CellGraphTypes<R>> {
	readonly border: LatticeDirectedEdge<R>;
}

/**
 * The graph of adjacent cells of a {@link LatticePatch}.
 *
 * @remarks
 * Use this view for constraints on paths or regions of cells. Unlike a
 * full planar dual it has no exterior vertex, no hole vertices and no
 * face objects. Only borders between two included cells become edges.
 */
export class CellAdjacencyGraph<R = never>
	implements PlanarGraph<CellGraphTypes<R>>
{
	readonly #vertices = new Map<LatticeFace<R>, CellVertex<R>>();
	readonly #edges = new Map<LatticeEdge<R>, CellEdge<R>>();
	readonly #directions = new Map<
		LatticeDirectedEdge<R>,
		DirectedCellEdge<R>
	>();

	constructor(private readonly patch: LatticePatch<R>) {}

	*vertices() {
		for (const face of this.patch.faces()) {
			yield this.getVertex(face);
		}
	}

	*edges() {
		for (const border of this.patch.edges()) {
			if (border.incidentFaces().length === 2) {
				yield this.getEdge(border);
			}
		}
	}

	*directedEdges() {
		for (const edge of this.edges()) {
			const crossing = this.getDirectedEdge(edge.border.asDirectedEdge());
			yield crossing;
			yield crossing.invert();
		}
	}

	faces(): never[] {
		return [];
	}

	getVertex(face: LatticeFace<R>): CellVertex<R> {
		return getOrCreate(this.#vertices, face, () => {
			if (
				!face.isInBounds() ||
				this.patch.getFace(face.address) !== face
			) {
				throw new Error('Expected a face in this lattice patch.');
			}
			const graph = this;
			return {
				type: 'vertex',
				face,
				*neighbors() {
					for (const neighbor of face.neighbors()) {
						yield graph.getVertex(neighbor);
					}
				},
				*outgoingEdges() {
					for (const edge of face.boundary()) {
						if (edge.leftFace.isInBounds()) {
							yield graph.getDirectedEdge(edge);
						}
					}
				},
				*incomingEdges() {
					for (const edge of this.outgoingEdges()) {
						yield edge.invert();
					}
				},
				*incidentEdges() {
					for (const edge of this.outgoingEdges()) {
						yield edge.toUndirected();
					}
				},
			};
		});
	}

	private getEdge(border: LatticeEdge<R>): CellEdge<R> {
		return getOrCreate(this.#edges, border, () => {
			const [a, b] = border.incidentFaces();
			return {
				type: 'edge',
				border,
				vertices: [this.getVertex(a), this.getVertex(b)],
				*neighbors() {
					for (const vertex of this.vertices) {
						for (const edge of vertex.incidentEdges()) {
							if (edge !== this) {
								yield edge;
							}
						}
					}
				},
			};
		});
	}

	private getDirectedEdge(
		border: LatticeDirectedEdge<R>
	): DirectedCellEdge<R> {
		return getOrCreate(this.#directions, border, () => ({
			type: 'directedEdge',
			border,
			from: this.getVertex(border.rightFace),
			to: this.getVertex(border.leftFace),
			invert: () => this.getDirectedEdge(border.invert()),
			toUndirected: () => this.getEdge(border.toUndirected()),
			successors() {
				return this.to.outgoingEdges();
			},
			predecessors() {
				return this.from.incomingEdges();
			},
			*neighbors() {
				yield* this.predecessors();
				yield* this.successors();
			},
		}));
	}
}
