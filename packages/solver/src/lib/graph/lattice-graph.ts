import {
	assertLatticeOffset,
	type LatticeAddress,
} from '../lattice-address.js';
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
import { PolyominoSpace } from './polyomino.js';

export interface LatticeGraphTypes<R = never> {
	coord: Point;
	vertex: LatticeVertex<R>;
	edge: LatticeEdge<R>;
	directedEdge: LatticeDirectedEdge<R>;
	face: LatticeFace<R>;
}

/** All navigation within a patch returns members of the same entity family. */
interface PatchTypes<R, T extends PatchTypes<R, T>> {
	coord: Point;
	face: LatticeFace<R, T>;
	vertex: LatticeVertex<R, T>;
	edge: LatticeEdge<R, T>;
	directedEdge: LatticeDirectedEdge<R, T>;
}

type Constructors<R, T extends PatchTypes<R, T>> = {
	[K in 'face' | 'vertex' | 'edge' | 'directedEdge']: new (
		geometry: PatchGeometry<R, T>,
		rep: {
			face: TileFace<R>;
			vertex: TileVertex<R>;
			edge: TileEdge<R>;
			directedEdge: TileDirectedEdge<R>;
		}[K],
		offset: Vector
	) => T[K];
};

function offsetKey(offset: Vector) {
	assertLatticeOffset(offset);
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
class PatchGeometry<R, T extends PatchTypes<R, T>> {
	readonly #faceIndices = new Map<TileFace<R>, Map<string, number>>();
	readonly included: Translated<TileFace<R>>[] = [];
	readonly bounds: Readonly<{
		minX: number;
		minY: number;
		maxX: number;
		maxY: number;
	}>;

	constructor(
		readonly tiling: PeriodicTiling<R>,
		addresses: Iterable<LatticeAddress<R>>,
		private readonly constructors: Constructors<R, T>
	) {
		let minX = Infinity,
			minY = Infinity,
			maxX = -Infinity,
			maxY = -Infinity;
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
			minX = Math.min(minX, address.x);
			minY = Math.min(minY, address.y);
			maxX = Math.max(maxX, address.x);
			maxY = Math.max(maxY, address.y);
		}
		this.bounds = this.included.length
			? { minX, minY, maxX, maxY }
			: { minX: 0, minY: 0, maxX: -1, maxY: -1 };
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
		(rep: TileFace<R>, offset) =>
			new this.constructors.face(this, rep, offset)
	);
	readonly vertex = placements(
		(rep: TileVertex<R>, offset) =>
			new this.constructors.vertex(this, rep, offset)
	);
	readonly edge = placements(
		(rep: TileEdge<R>, offset) =>
			new this.constructors.edge(this, rep, offset)
	);
	readonly directedEdge = placements(
		(rep: TileDirectedEdge<R>, offset) =>
			new this.constructors.directedEdge(this, rep, offset)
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
export abstract class LatticePatchBase<R, T extends PatchTypes<R, T>>
	implements PlanarGraph<T>
{
	protected readonly geometry: PatchGeometry<R, T>;
	#polyominoes?: PolyominoSpace<R, T['face']>;

	protected constructor(
		tiling: PeriodicTiling<R>,
		addresses: Iterable<LatticeAddress<R>>,
		constructors: Constructors<R, T>
	) {
		this.geometry = new PatchGeometry(tiling, addresses, constructors);
	}

	/** Inclusive translation coordinates, not drawing coordinates. Empty patches span zero steps. */
	get bounds() {
		return this.geometry.bounds;
	}

	/** Translation periods in drawing coordinates. */
	get basis() {
		return this.geometry.tiling.basis;
	}

	/** Construct a canonical shape, defaulting to the entire patch as a placement region. */
	polyomino(faces: Iterable<T['face']> = this.faces()) {
		this.#polyominoes ??= new PolyominoSpace(
			this.geometry.tiling,
			(address) => this.getFace(address)
		);
		return this.#polyominoes.get(faces);
	}

	/** Resolve an address even if it lies outside the patch. */
	getFace(address: LatticeAddress<R>): T['face'] {
		return this.geometry.face(
			this.geometry.tiling.representative(address),
			new Vector(address.x, address.y)
		);
	}

	*faces() {
		for (const { representative, offset } of this.geometry.included) {
			yield this.geometry.face(representative, offset);
		}
	}

	/** Each unordered pair of included faces once. Vertex sharing includes shared edges. */
	*adjacentFacePairs(
		sharing: 'edge' | 'vertex'
	): IterableIterator<[T['face'], T['face']]> {
		const seen = new Set<T['face']>();
		for (const face of this.faces()) {
			const neighbors =
				sharing === 'edge' ? face.neighbors() : face.vertexNeighbors();
			for (const other of neighbors) {
				if (!seen.has(other)) {
					yield [face, other];
				}
			}
			seen.add(face);
		}
	}

	private *distinct<U>(incident: (face: T['face']) => Iterable<U>) {
		const seen = new Set<U>();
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

/** A finite patch using the standard lattice entities. */
export class LatticePatch<R = never> extends LatticePatchBase<
	R,
	LatticeGraphTypes<R>
> {
	constructor(
		tiling: PeriodicTiling<R>,
		addresses: Iterable<LatticeAddress<R>>
	) {
		super(tiling, addresses, {
			face: LatticeFace,
			vertex: LatticeVertex,
			edge: LatticeEdge,
			directedEdge: LatticeDirectedEdge,
		});
	}
}

/** One translated polygon, whether inside or outside the patch. */
export class LatticeFace<
	R = never,
	T extends PatchTypes<R, T> = LatticeGraphTypes<R>
> {
	readonly type = 'face';

	constructor(
		protected readonly geometry: PatchGeometry<R, T>,
		private readonly representative: TileFace<R>,
		private readonly offset: Vector
	) {}

	get address(): LatticeAddress<R> {
		return this.geometry.tiling.translateLattice(
			this.representative.address,
			this.offset
		);
	}

	isInBounds() {
		return this.geometry.contains(this.representative, this.offset);
	}

	/** Move by integer multiples of the tiling's basis vectors, preserving the orbit. */
	translateLattice(offset: Vector): T['face'] {
		return this.geometry.face(this.representative, this.offset.add(offset));
	}

	get center() {
		return this.geometry.tiling.center(this.address);
	}

	/** Clockwise traversals, including edges along holes and the outer boundary. */
	*boundary(): IterableIterator<T['directedEdge']> {
		for (const { representative, offset } of this.representative.boundary) {
			yield this.geometry.directedEdge(
				representative,
				this.offset.add(offset)
			);
		}
	}

	/** Exit of a ray from the center of a convex face. A corner has no unique exit edge. */
	exitEdge(direction: Vector): T['directedEdge'] {
		const center = this.center;
		for (const edge of this.boundary()) {
			// A clockwise boundary crosses the forward ray from left to right.
			if (
				direction.cross(edge.from.point.subtract(center)) < 0 &&
				direction.cross(edge.to.point.subtract(center)) > 0
			) {
				return edge;
			}
		}
		throw new Error('Expected a ray crossing the interior of a face edge.');
	}

	/** Follow a lattice direction past the patch boundary, excluding this face. */
	*extendLine(direction: Vector, count: number): IterableIterator<T['face']> {
		let face: LatticeFace<R, T> = this;
		for (let i = 0; i < count; i++) {
			const next: T['face'] = face.exitEdge(direction).leftFace;
			yield next;
			face = next;
		}
	}

	*incidentVertices() {
		for (const edge of this.boundary()) {
			yield edge.from;
		}
	}

	/** Unordered neighbors sharing at least one vertex, including edge neighbors. */
	vertexNeighbors({ includeOutside = false } = {}) {
		const neighbors = new Set<T['face']>();
		for (const vertex of this.incidentVertices()) {
			for (const face of vertex.incidentFaces({ includeOutside })) {
				if (face !== this) {
					neighbors.add(face);
				}
			}
		}
		return neighbors;
	}

	/** Clockwise vertex neighbors, retaining positions outside the patch and in holes. */
	getNeighborRing(): T['face'][] {
		const center = this.center;
		const angles = new Map<T['face'], number>();
		for (const face of this.vertexNeighbors({ includeOutside: true })) {
			const offset = face.center.subtract(center);
			angles.set(face, Math.atan2(offset.dy, offset.dx));
		}
		return [...angles.keys()].sort(
			(a, b) => angles.get(a)! - angles.get(b)!
		);
	}

	*incidentEdges() {
		for (const edge of this.boundary()) {
			yield edge.toUndirected();
		}
	}

	*neighbors(): IterableIterator<T['face']> {
		for (const edge of this.boundary()) {
			const neighbor = edge.leftFace;
			if (neighbor.isInBounds()) {
				yield neighbor;
			}
		}
	}
}

/** A corner shared by all polygons meeting at the same translated vertex. */
export class LatticeVertex<
	R = never,
	T extends PatchTypes<R, T> = LatticeGraphTypes<R>
> {
	readonly type = 'vertex';

	constructor(
		protected readonly geometry: PatchGeometry<R, T>,
		private readonly representative: TileVertex<R>,
		private readonly offset: Vector
	) {}

	get point() {
		return this.representative.point.add(
			this.geometry.tiling.displacement(this.offset)
		);
	}

	translateLattice(offset: Vector): T['vertex'] {
		return this.geometry.vertex(
			this.representative,
			this.offset.add(offset)
		);
	}

	isInBounds() {
		return !this.incidentFaces().next().done;
	}

	/** All faces around the vertex are present, with no gaps at holes or the outer boundary. */
	isInterior() {
		for (const edge of this.allOutgoingEdges()) {
			if (!edge.rightFace.isInBounds()) {
				return false;
			}
		}
		return true;
	}

	private *allOutgoingEdges() {
		for (const ref of this.representative.outgoingEdges) {
			yield this.geometry.directedEdge(
				ref.representative,
				this.offset.add(ref.offset)
			);
		}
	}

	*incidentFaces({ includeOutside = false } = {}): IterableIterator<
		T['face']
	> {
		// Each clockwise polygon contributes exactly one outgoing traversal.
		for (const edge of this.allOutgoingEdges()) {
			const face = edge.rightFace;
			if (includeOutside || face.isInBounds()) {
				yield face;
			}
		}
	}

	*outgoingEdges(): IterableIterator<T['directedEdge']> {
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

	*neighbors(): IterableIterator<T['vertex']> {
		for (const edge of this.outgoingEdges()) {
			yield edge.to;
		}
	}

	toString() {
		return this.point.toString();
	}
}

/** An undirected segment, included when at least one incident face is in the patch. */
export class LatticeEdge<
	R = never,
	T extends PatchTypes<R, T> = LatticeGraphTypes<R>
> {
	readonly type = 'edge';

	constructor(
		protected readonly geometry: PatchGeometry<R, T>,
		private readonly representative: TileEdge<R>,
		private readonly offset: Vector
	) {}

	get vertices(): [T['vertex'], T['vertex']] {
		const [a, b] = this.representative.vertices;
		return [
			this.geometry.vertex(a.representative, this.offset.add(a.offset)),
			this.geometry.vertex(b.representative, this.offset.add(b.offset)),
		];
	}

	asDirectedEdge(): T['directedEdge'] {
		return this.geometry.directedEdge(
			this.representative.asDirectedEdge(),
			this.offset
		);
	}

	translateLattice(offset: Vector): T['edge'] {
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
	incidentFaces(): T['face'][] {
		return this.geometry.incidentFaces(this.representative, this.offset);
	}

	*neighbors(): IterableIterator<T['edge']> {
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
export class LatticeDirectedEdge<
	R = never,
	T extends PatchTypes<R, T> = LatticeGraphTypes<R>
> {
	readonly type = 'directedEdge';

	constructor(
		protected readonly geometry: PatchGeometry<R, T>,
		private readonly representative: TileDirectedEdge<R>,
		private readonly offset: Vector
	) {}

	get from(): T['vertex'] {
		const { representative, offset } = this.representative.from;
		return this.geometry.vertex(representative, this.offset.add(offset));
	}

	get to(): T['vertex'] {
		const { representative, offset } = this.representative.to;
		return this.geometry.vertex(representative, this.offset.add(offset));
	}

	get leftFace(): T['face'] {
		const { representative, offset } = this.representative.leftFace;
		return this.geometry.face(representative, this.offset.add(offset));
	}

	get rightFace(): T['face'] {
		const { representative, offset } = this.representative.rightFace;
		return this.geometry.face(representative, this.offset.add(offset));
	}

	isInBounds() {
		return this.toUndirected().isInBounds();
	}

	translateLattice(offset: Vector): T['directedEdge'] {
		return this.geometry.directedEdge(
			this.representative,
			this.offset.add(offset)
		);
	}

	invert(): T['directedEdge'] {
		return this.geometry.directedEdge(
			this.representative.inverse,
			this.offset
		);
	}

	toUndirected(): T['edge'] {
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
