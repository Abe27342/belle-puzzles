import { assertDefined } from '../utils.js';
import type { ConcreteGraphTypes, PlanarGraph } from './grid.js';

export interface DualGraphTypes<T extends ConcreteGraphTypes<T>> {
	coord: T['coord'];
	vertex: DualVertex<T>;
	edge: DualEdge<T>;
	directedEdge: DualDirectedEdge<T>;
	face: DualFace<T>;
}

interface BoundaryEntry<T extends ConcreteGraphTypes<T>> {
	right: DualVertex<T>;
	previous: T['directedEdge'];
}

/**
 * The dual of a finite puzzle board, restricted to its included cells.
 *
 * @remarks
 * Each primal face becomes a vertex. Only shared edges give rise to dual
 * edges, and only fully surrounded vertices give rise to dual faces. There
 * is no vertex for the exterior or for a missing cell. A cycle around a
 * hole does not create a new face.
 *
 * The primal graph must have stable identities and clockwise face boundaries.
 * Each dual element retains its corresponding primal element as `primal`.
 *
 * @see [Dual graphs of puzzle boards](../../../README.md#dual-graphs)
 */
export class DualGraph<T extends ConcreteGraphTypes<T>>
	implements PlanarGraph<DualGraphTypes<T>>
{
	readonly #vertices = new Map<T['face'], DualVertex<T>>();
	readonly #edges = new Map<T['edge'], DualEdge<T>>();
	readonly #directions = new Map<T['directedEdge'], DualDirectedEdge<T>>();
	readonly #faces = new Map<T['vertex'], DualFace<T>>();

	constructor(readonly primal: PlanarGraph<T>) {
		const boundaries = new Map<T['directedEdge'], BoundaryEntry<T>>();
		for (const face of primal.faces()) {
			const vertex = new DualVertex<T>(face, this);
			this.#vertices.set(face, vertex);
			const boundary = [...face.boundary()];
			for (const [i, edge] of boundary.entries()) {
				boundaries.set(edge, {
					right: vertex,
					previous:
						boundary[(i + boundary.length - 1) % boundary.length],
				});
			}
		}

		for (const edge of primal.edges()) {
			const [a, b] = edge.incidentFaces();
			if (a && b) {
				this.#edges.set(
					edge,
					new DualEdge<T>(
						edge,
						[this.getVertex(a), this.getVertex(b)],
						this
					)
				);
			}
		}

		for (const traversal of primal.directedEdges()) {
			const edge = this.getEdge(traversal.toUndirected());
			if (edge) {
				const from = assertDefined(
					boundaries.get(traversal)?.right,
					'Missing clockwise traversal of shared edge.'
				);
				const to = assertDefined(
					boundaries.get(traversal.invert())?.right,
					'Missing reverse traversal of shared edge.'
				);
				this.#directions.set(
					traversal,
					new DualDirectedEdge<T>(traversal, from, to, edge, this)
				);
			}
		}

		for (const vertex of primal.vertices()) {
			const boundary = this.traceFace(vertex, boundaries);
			if (boundary) {
				this.#faces.set(vertex, new DualFace<T>(vertex, boundary));
			}
		}
	}

	/**
	 * Crossing an incoming primal edge from right to left keeps the vertex
	 * on the right of the dual walk. In the face we enter, the edge preceding
	 * the inverse traversal ends at that same vertex.
	 *
	 * @remarks
	 * Primal vertices need not enumerate their incident edges in cyclic order.
	 * A missing crossing breaks the cycle at a boundary, including a hole.
	 */
	private traceFace(
		vertex: T['vertex'],
		boundaries: ReadonlyMap<T['directedEdge'], BoundaryEntry<T>>
	) {
		const incoming = [...vertex.incomingEdges()];
		if (
			!incoming.length ||
			incoming.some((edge) => !this.#directions.has(edge))
		) {
			return undefined;
		}
		const boundary: DualDirectedEdge<T>[] = [];
		let current = incoming[0];
		do {
			boundary.push(
				assertDefined(
					this.getDirectedEdge(current),
					'Incomplete dual face boundary.'
				)
			);
			current = assertDefined(
				boundaries.get(current.invert()),
				'Missing preceding boundary edge.'
			).previous;
		} while (current !== incoming[0] && boundary.length < incoming.length);
		if (current !== incoming[0] || boundary.length !== incoming.length) {
			throw new Error(
				'Expected a single cycle around an interior vertex.'
			);
		}
		return boundary;
	}

	vertices() {
		return this.#vertices.values();
	}
	edges() {
		return this.#edges.values();
	}
	directedEdges() {
		return this.#directions.values();
	}
	faces() {
		return this.#faces.values();
	}

	/** Look up the vertex for an included primal face. */
	getVertex(face: T['face']) {
		return assertDefined(
			this.#vertices.get(face),
			'Expected a face of the primal graph.'
		);
	}

	/** Boundary edges have no dual edge. */
	getEdge(edge: T['edge']) {
		return this.#edges.get(edge);
	}

	/** Cross a shared primal edge from the face on its right to the face on its left. */
	getDirectedEdge(edge: T['directedEdge']) {
		return this.#directions.get(edge);
	}

	/** Boundary vertices have no dual face. */
	getFace(vertex: T['vertex']) {
		return this.#faces.get(vertex);
	}
}

/** A primal face viewed as a vertex in the cell adjacency graph. */
class DualVertex<T extends ConcreteGraphTypes<T>> {
	readonly type = 'vertex';
	constructor(
		readonly primal: T['face'],
		private readonly graph: DualGraph<T>
	) {}

	*outgoingEdges(): IterableIterator<DualDirectedEdge<T>> {
		for (const traversal of this.primal.boundary()) {
			const edge = this.graph.getDirectedEdge(traversal);
			if (edge) {
				yield edge;
			}
		}
	}
	*incomingEdges() {
		for (const edge of this.outgoingEdges()) {
			yield edge.invert();
		}
	}
	*incidentEdges() {
		for (const edge of this.outgoingEdges()) {
			yield edge.toUndirected();
		}
	}
	*incidentFaces() {
		for (const vertex of this.primal.incidentVertices()) {
			const face = this.graph.getFace(vertex);
			if (face) {
				yield face;
			}
		}
	}
	*neighbors(): IterableIterator<DualVertex<T>> {
		for (const edge of this.outgoingEdges()) {
			yield edge.to;
		}
	}
}

/** An adjacency between the two faces sharing a primal edge. */
class DualEdge<T extends ConcreteGraphTypes<T>> {
	readonly type = 'edge';
	constructor(
		readonly primal: T['edge'],
		readonly vertices: [DualVertex<T>, DualVertex<T>],
		private readonly graph: DualGraph<T>
	) {}

	*incidentFaces(): IterableIterator<DualFace<T>> {
		for (const vertex of this.primal.vertices) {
			const face = this.graph.getFace(vertex);
			if (face) {
				yield face;
			}
		}
	}
	*neighbors(): IterableIterator<DualEdge<T>> {
		for (const vertex of this.vertices) {
			for (const edge of vertex.incidentEdges()) {
				if (edge !== this) {
					yield edge;
				}
			}
		}
	}
}

/** A right-to-left crossing of a directed primal edge. */
class DualDirectedEdge<T extends ConcreteGraphTypes<T>> {
	readonly type = 'directedEdge';
	constructor(
		readonly primal: T['directedEdge'],
		readonly from: DualVertex<T>,
		readonly to: DualVertex<T>,
		private readonly edge: DualEdge<T>,
		private readonly graph: DualGraph<T>
	) {}

	invert(): DualDirectedEdge<T> {
		return assertDefined(
			this.graph.getDirectedEdge(this.primal.invert()),
			'Missing inverse dual edge.'
		);
	}
	toUndirected() {
		return this.edge;
	}
	successors() {
		return this.to.outgoingEdges();
	}
	predecessors() {
		return this.from.incomingEdges();
	}
	*neighbors() {
		yield* this.predecessors();
		yield* this.successors();
	}
}

/** A clockwise cycle around a fully surrounded primal vertex. */
class DualFace<T extends ConcreteGraphTypes<T>> {
	readonly type = 'face';
	constructor(
		readonly primal: T['vertex'],
		private readonly cycle: readonly DualDirectedEdge<T>[]
	) {}

	boundary() {
		return this.cycle;
	}
	*incidentEdges() {
		for (const traversal of this.cycle) {
			yield traversal.toUndirected();
		}
	}
	*incidentVertices() {
		for (const traversal of this.cycle) {
			yield traversal.from;
		}
	}
	*neighbors(): IterableIterator<DualFace<T>> {
		for (const edge of this.incidentEdges()) {
			for (const face of edge.incidentFaces()) {
				if (face !== this) {
					yield face;
				}
			}
		}
	}
}

export type { DualVertex, DualEdge, DualDirectedEdge, DualFace };
