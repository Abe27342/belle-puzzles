import type { LatticeAddress } from '../lattice-address.js';
import { getOrCreate } from '../utils.js';
import type { PlanarGraph } from './grid.js';
import type {
	PeriodicTiling,
	TileDirectedEdge,
	TileEdge,
	TileFace,
	TileVertex,
	Translated,
} from './periodic-tiling.js';
import { Point, Vector } from './point.js';

export interface LatticeGraphTypes<R = never> {
	coord: Point;
	vertex: LatticeVertex<R>;
	edge: LatticeEdge<R>;
	directedEdge: LatticeDirectedEdge<R>;
	face: LatticeFace<R>;
}

function offsetKey(offset: Vector) {
	if (!Number.isSafeInteger(offset.dx) || !Number.isSafeInteger(offset.dy)) {
		throw new Error(
			`Expected integer lattice coordinates, received ${offset}.`
		);
	}
	return offset.toString();
}

/** Cache by orbit identity and integer translation, not by the path taken to get here. */
function placements<T, U>(create: (representative: T, offset: Vector) => U) {
	const cache = new Map<T, Map<string, U>>();
	return (representative: T, offset: Vector) => {
		const copies = getOrCreate(
			cache,
			representative,
			() => new Map<string, U>()
		);
		return getOrCreate(copies, offsetKey(offset), () =>
			create(representative, offset)
		);
	};
}

/** One patch's identity caches. Only the input addresses determine membership. */
class PatchGeometry<R> {
	readonly #faceIndices = new Map<TileFace<R>, Map<string, number>>();
	readonly included: Translated<TileFace<R>>[] = [];

	constructor(
		readonly tiling: PeriodicTiling<R>,
		addresses: Iterable<LatticeAddress<R>>
	) {
		for (const address of addresses) {
			const representative = tiling.representative(address);
			const copies = getOrCreate(
				this.#faceIndices,
				representative,
				() => new Map<string, number>()
			);
			const offset = new Vector(address.x, address.y);
			const key = offsetKey(offset);
			if (copies.has(key)) {
				throw new Error(`Duplicate lattice address ${key}.`);
			}
			copies.set(key, this.included.length);
			this.included.push({ representative, offset });
		}
	}

	private faceIndex(rep: TileFace<R>, offset: Vector) {
		return this.#faceIndices.get(rep)?.get(offsetKey(offset));
	}

	contains(rep: TileFace<R>, offset: Vector) {
		return this.faceIndex(rep, offset) !== undefined;
	}

	incidentFaces(edge: TileEdge<R>, offset: Vector) {
		return edge.faces
			.map((ref) =>
				this.faceIndex(ref.representative, offset.add(ref.offset))
			)
			.filter((index) => index !== undefined)
			.sort((a, b) => a - b)
			.map((index) => {
				const placement = this.included[index];
				return this.face(placement.representative, placement.offset);
			});
	}

	readonly face = placements(
		(rep: TileFace<R>, offset) => new LatticeFace(this, rep, offset)
	);
	readonly vertex = placements(
		(rep: TileVertex<R>, offset) => new LatticeVertex(this, rep, offset)
	);
	readonly edge = placements(
		(rep: TileEdge<R>, offset) => new LatticeEdge(this, rep, offset)
	);
	readonly directedEdge = placements(
		(rep: TileDirectedEdge<R>, offset) =>
			new LatticeDirectedEdge(this, rep, offset)
	);
}

/**
 * A finite set of faces of a periodic tiling, together with their edges and vertices.
 *
 * @remarks
 * Lookups and translations can reach the entire tiling. Only supplied faces
 * participate in enumeration, including when a hole is visited first.
 * Each patch owns its objects, so any two paths to the same element in
 * this patch return the same object. Faces iterate in input order; vertices
 * and edges follow their first occurrence on a clockwise face boundary.
 *
 * @see {@link PeriodicTiling}
 */
export class LatticePatch<R = never>
	implements PlanarGraph<LatticeGraphTypes<R>>
{
	readonly #geometry: PatchGeometry<R>;

	constructor(
		tiling: PeriodicTiling<R>,
		addresses: Iterable<LatticeAddress<R>>
	) {
		this.#geometry = new PatchGeometry(tiling, addresses);
	}

	/** Resolve an address even if it lies outside the patch. */
	getFace(address: LatticeAddress<R>): LatticeFace<R> {
		return this.#geometry.face(
			this.#geometry.tiling.representative(address),
			new Vector(address.x, address.y)
		);
	}

	*faces() {
		for (const { representative, offset } of this.#geometry.included) {
			yield this.#geometry.face(representative, offset);
		}
	}

	private *distinct<T>(incident: (face: LatticeFace<R>) => Iterable<T>) {
		const seen = new Set<T>();
		for (const face of this.faces()) {
			for (const element of incident(face)) {
				if (!seen.has(element)) {
					seen.add(element);
					yield element;
				}
			}
		}
	}

	vertices() {
		return this.distinct((face) => face.incidentVertices());
	}

	edges() {
		return this.distinct((face) => face.incidentEdges());
	}

	*directedEdges() {
		for (const edge of this.edges()) {
			const traversal = edge.asDirectedEdge();
			yield traversal;
			yield traversal.invert();
		}
	}
}

/** One translated polygon, whether inside or outside the patch. */
class LatticeFace<R = never> {
	readonly type = 'face';

	constructor(
		private readonly geometry: PatchGeometry<R>,
		private readonly representative: TileFace<R>,
		private readonly offset: Vector
	) {}

	get address(): LatticeAddress<R> {
		return this.geometry.tiling.translate(
			this.representative.address,
			this.offset
		);
	}

	isInBounds() {
		return this.geometry.contains(this.representative, this.offset);
	}

	translate(offset: Vector): LatticeFace<R> {
		return this.geometry.face(this.representative, this.offset.add(offset));
	}

	get center() {
		return this.geometry.tiling.center(this.address);
	}

	/** Clockwise traversals, including edges along holes and the outer boundary. */
	*boundary(): IterableIterator<LatticeDirectedEdge<R>> {
		for (const { representative, offset } of this.representative.boundary) {
			yield this.geometry.directedEdge(
				representative,
				this.offset.add(offset)
			);
		}
	}

	*incidentVertices() {
		for (const edge of this.boundary()) {
			yield edge.from;
		}
	}

	*incidentEdges() {
		for (const edge of this.boundary()) {
			yield edge.toUndirected();
		}
	}

	*neighbors(): IterableIterator<LatticeFace<R>> {
		for (const edge of this.boundary()) {
			const neighbor = edge.leftFace;
			if (neighbor.isInBounds()) {
				yield neighbor;
			}
		}
	}
}

/** A corner shared by all polygons meeting at the same translated vertex. */
class LatticeVertex<R = never> {
	readonly type = 'vertex';

	constructor(
		private readonly geometry: PatchGeometry<R>,
		private readonly representative: TileVertex<R>,
		private readonly offset: Vector
	) {}

	get point() {
		return this.representative.point.add(
			this.geometry.tiling.displacement(this.offset)
		);
	}

	translate(offset: Vector): LatticeVertex<R> {
		return this.geometry.vertex(
			this.representative,
			this.offset.add(offset)
		);
	}

	isInBounds() {
		return !this.incidentFaces().next().done;
	}

	private *allOutgoingEdges() {
		for (const ref of this.representative.outgoingEdges) {
			yield this.geometry.directedEdge(
				ref.representative,
				this.offset.add(ref.offset)
			);
		}
	}

	*incidentFaces(): IterableIterator<LatticeFace<R>> {
		// Each clockwise polygon contributes exactly one outgoing traversal.
		for (const edge of this.allOutgoingEdges()) {
			const face = edge.rightFace;
			if (face.isInBounds()) {
				yield face;
			}
		}
	}

	*outgoingEdges(): IterableIterator<LatticeDirectedEdge<R>> {
		for (const edge of this.allOutgoingEdges()) {
			if (edge.isInBounds()) {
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

	*neighbors(): IterableIterator<LatticeVertex<R>> {
		for (const edge of this.outgoingEdges()) {
			yield edge.to;
		}
	}

	toString() {
		return this.point.toString();
	}
}

/** An undirected segment, included when at least one incident face is in the patch. */
class LatticeEdge<R = never> {
	readonly type = 'edge';

	constructor(
		private readonly geometry: PatchGeometry<R>,
		private readonly representative: TileEdge<R>,
		private readonly offset: Vector
	) {}

	get vertices(): [LatticeVertex<R>, LatticeVertex<R>] {
		const [a, b] = this.representative.vertices;
		return [
			this.geometry.vertex(a.representative, this.offset.add(a.offset)),
			this.geometry.vertex(b.representative, this.offset.add(b.offset)),
		];
	}

	asDirectedEdge(): LatticeDirectedEdge<R> {
		return this.geometry.directedEdge(
			this.representative.asDirectedEdge(),
			this.offset
		);
	}

	translate(offset: Vector): LatticeEdge<R> {
		return this.geometry.edge(this.representative, this.offset.add(offset));
	}

	isInBounds() {
		return this.representative.faces.some((ref) =>
			this.geometry.contains(
				ref.representative,
				this.offset.add(ref.offset)
			)
		);
	}

	/** Included faces in patch input order, independent of which traversal was visited first. */
	incidentFaces(): LatticeFace<R>[] {
		return this.geometry.incidentFaces(this.representative, this.offset);
	}

	*neighbors(): IterableIterator<LatticeEdge<R>> {
		for (const vertex of this.vertices) {
			for (const edge of vertex.incidentEdges()) {
				if (edge !== this) {
					yield edge;
				}
			}
		}
	}
}

/**
 * A traversal whose endpoints and incident faces can be followed beyond patch bounds.
 *
 * @remarks
 * The right face of a clockwise boundary traversal is the polygon being
 * walked. Its left face is the neighbor across the border. Use `invert()`
 * to walk the same edge in the other direction, swapping these faces.
 */
class LatticeDirectedEdge<R = never> {
	readonly type = 'directedEdge';

	constructor(
		private readonly geometry: PatchGeometry<R>,
		private readonly representative: TileDirectedEdge<R>,
		private readonly offset: Vector
	) {}

	get from(): LatticeVertex<R> {
		const { representative, offset } = this.representative.from;
		return this.geometry.vertex(representative, this.offset.add(offset));
	}

	get to(): LatticeVertex<R> {
		const { representative, offset } = this.representative.to;
		return this.geometry.vertex(representative, this.offset.add(offset));
	}

	get leftFace(): LatticeFace<R> {
		const { representative, offset } = this.representative.leftFace;
		return this.geometry.face(representative, this.offset.add(offset));
	}

	get rightFace(): LatticeFace<R> {
		const { representative, offset } = this.representative.rightFace;
		return this.geometry.face(representative, this.offset.add(offset));
	}

	isInBounds() {
		return this.toUndirected().isInBounds();
	}

	translate(offset: Vector): LatticeDirectedEdge<R> {
		return this.geometry.directedEdge(
			this.representative,
			this.offset.add(offset)
		);
	}

	invert(): LatticeDirectedEdge<R> {
		return this.geometry.directedEdge(
			this.representative.inverse,
			this.offset
		);
	}

	toUndirected(): LatticeEdge<R> {
		return this.geometry.edge(this.representative.edge, this.offset);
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

export type { LatticeFace, LatticeVertex, LatticeEdge, LatticeDirectedEdge };
