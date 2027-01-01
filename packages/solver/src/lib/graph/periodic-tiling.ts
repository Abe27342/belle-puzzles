import type { LatticeAddress } from '../lattice-address.js';
import { getOrCreate } from '../utils.js';
import { Point, Vector, type PointLike, type VectorLike } from './point.js';

/**
 * A polygon representing one face orbit in the fundamental domain.
 *
 * @remarks
 * Supply only the representative, not translation coordinates. Each
 * compiled {@link TileFace} starts at lattice address `(0, 0)` even when
 * its center lies elsewhere in the embedding plane.
 *
 * @see {@link PeriodicTilingDefinition}
 */
export type FundamentalDomainTile<R = never> = Pick<
	LatticeAddress<R>,
	'representative'
> & {
	readonly center: PointLike;
	/**
	 * Successive corners of the polygon in clockwise order (with y-down coordinates).
	 */
	readonly corners: readonly PointLike[];
};

/**
 * Definition for a periodic tiling of the plane.
 *
 * @remarks
 * Every tile must be a translation of exactly one polygon in the fundamental
 * domain by an integer combination of the basis vectors. For example, the
 * [hexagonal and triangular tilings](./tilings.ts) use the same basis, but
 * triangles need two representatives because translation preserves orientation.
 *
 * @see [Fundamental domains and basis vectors for four tilings](../../../periodic-tilings.svg)
 * @see [How polygons determine graph incidence](../../../README.md#from-polygons-to-a-graph)
 */
export interface PeriodicTilingDefinition<R = never> {
	/** Optional generators of the tiling's dihedral symmetries, acting on face addresses. */
	readonly symmetries?: {
		readonly rotationOrder: number;
		rotate(address: LatticeAddress<R>): LatticeAddress<R>;
		reflect(address: LatticeAddress<R>): LatticeAddress<R>;
	};
	/**
	 * The two basis vectors defining the periodic tiling lattice.
	 */
	readonly basis: readonly [VectorLike, VectorLike];
	/**
	 * Tiles forming a complete fundamental domain of the tiling.
	 */
	readonly fundamentalDomain: readonly FundamentalDomainTile<R>[];
	/**
	 * @returns a human-readable key for each representative of the fundamental domain.
	 */
	readonly representativeKey: (
		representative: LatticeAddress<R>['representative']
	) => string;
}

/**
 * A reference to a translated copy of a graph element.
 *
 * @remarks
 * The offset is relative to the element holding the reference. Add it to
 * the current placement when following the reference. Its components count
 * basis steps, not distances in the drawing.
 *
 * @see [Example: crossing a face boundary](../../../README.md#from-polygons-to-a-graph)
 */
export interface Translated<T> {
	readonly representative: T;
	readonly offset: Vector;
}

/**
 * One representative of a vertex orbit.
 *
 * @remarks
 * Each outgoing edge is translated so that its starting point coincides
 * with `point`. For example, the square tiling has only one vertex orbit,
 * but four directed edges leave each copy of that vertex.
 */
export interface TileVertex<R = never> {
	readonly point: Point;
	readonly outgoingEdges: readonly Translated<TileDirectedEdge<R>>[];
}

/**
 * A representative face with its boundary in clockwise order.
 *
 * @remarks
 * Each directed edge in the boundary has this face on its right. Its
 * left face, placed using both offsets, is the neighbor across the edge.
 *
 * @see {@link Translated}
 */
export interface TileFace<R = never> {
	readonly address: LatticeAddress<R>;
	readonly center: Point;
	readonly boundary: readonly Translated<TileDirectedEdge<R>>[];
}

/**
 * A traversal of an edge from one endpoint to the other.
 *
 * @remarks
 * `inverse` swaps the endpoints and the left and right faces. Both
 * traversals share the same {@link TileEdge} and its placement, so
 * reversing direction requires no additional translation.
 */
export interface TileDirectedEdge<R = never> {
	readonly from: Translated<TileVertex<R>>;
	readonly to: Translated<TileVertex<R>>;
	readonly leftFace: Translated<TileFace<R>>;
	readonly rightFace: Translated<TileFace<R>>;
	readonly edge: TileEdge<R>;
	readonly inverse: TileDirectedEdge<R>;
}

/**
 * An undirected edge and its two incident vertices and faces.
 *
 * @remarks
 * The order of each pair has no geometric significance. To distinguish
 * left from right, choose a traversal with {@link TileEdge.asDirectedEdge}.
 */
export interface TileEdge<R = never> {
	readonly vertices: readonly [
		Translated<TileVertex<R>>,
		Translated<TileVertex<R>>
	];
	readonly faces: readonly [Translated<TileFace<R>>, Translated<TileFace<R>>];
	/** Return one arbitrary but stable traversal. Use its `inverse` for the other. */
	asDirectedEdge(): TileDirectedEdge<R>;
}

/**
 * A finite description of an infinite edge-to-edge tiling by translations.
 *
 * @remarks
 * The collections contain one representative per translation orbit.
 * {@link Translated} references record how these representatives meet across
 * copies of the fundamental domain.
 *
 * The input polygons must tile the plane. Construction checks edge pairing
 * and total area, but does not test for arbitrary polygon intersections.
 *
 * @see {@link PeriodicTilingDefinition}
 * @see [Illustrated examples](../../../periodic-tilings.svg)
 */
export class PeriodicTiling<R = never> {
	readonly symmetries: PeriodicTilingDefinition<R>['symmetries'];
	readonly basis: readonly [Vector, Vector];
	readonly faces: readonly TileFace<R>[];
	readonly vertices: readonly TileVertex<R>[];
	readonly edges: readonly TileEdge<R>[];
	readonly directedEdges: readonly TileDirectedEdge<R>[];
	private readonly byKey = new Map<string, TileFace<R>>();
	private readonly representativeKey: PeriodicTilingDefinition<R>['representativeKey'];

	constructor({
		basis,
		fundamentalDomain,
		representativeKey,
		symmetries,
	}: PeriodicTilingDefinition<R>) {
		if (
			symmetries &&
			(!Number.isSafeInteger(symmetries.rotationOrder) ||
				symmetries.rotationOrder < 1)
		) {
			throw new Error('Expected a positive integer rotation order.');
		}
		this.symmetries = symmetries;
		const a = Vector.from(basis[0]);
		const b = Vector.from(basis[1]);
		this.basis = [a, b];
		this.representativeKey = representativeKey;
		const determinant = cross(a, b);
		if (
			![a.dx, a.dy, b.dx, b.dy, determinant].every(
				Number.isSafeInteger
			) ||
			!determinant
		) {
			throw new Error('Expected two independent integer periods.');
		}
		if (!fundamentalDomain.length) {
			throw new Error('Expected a nonempty fundamental domain.');
		}

		const builder = new FundamentalDomainBuilder<R>(a, b, determinant);
		let domainArea = 0;
		for (const tile of fundamentalDomain) {
			const { center, corners, representative } = tile;
			const key = representativeKey(representative);
			if (this.byKey.has(key)) {
				throw new Error('Expected one tile per face orbit.');
			}
			// Preserve the optional field from Pick; TypeScript can't narrow R here.
			const address = (
				'representative' in tile
					? { x: 0, y: 0, representative }
					: { x: 0, y: 0 }
			) as LatticeAddress<R>;
			const boundary: Translated<TileDirectedEdge<R>>[] = [];
			const face = { address, center: integerPoint(center), boundary };
			this.byKey.set(key, face);
			const points = corners.map(integerPoint);
			let twiceArea = 0;
			for (const [i, start] of points.entries()) {
				const end = points[(i + 1) % points.length];
				if (start.equals(end)) {
					throw new Error(
						'A tile edge must have distinct endpoints.'
					);
				}
				twiceArea += start.x * end.y - start.y * end.x;
				builder.addSegment(face, start, end);
			}
			if (twiceArea <= 0) {
				throw new Error(
					'Expected a clockwise polygon with positive area.'
				);
			}
			domainArea += twiceArea / 2;
		}
		this.faces = [...this.byKey.values()];
		const { vertices, edges, directedEdges } = builder.compileIncidence();
		if (domainArea !== Math.abs(determinant)) {
			throw new Error(
				'Tile areas must sum to the area of one period parallelogram.'
			);
		}
		this.vertices = vertices;
		this.edges = edges;
		this.directedEdges = directedEdges;
	}

	/** Look up the face in the fundamental domain, ignoring the address's translation. */
	representative(address: LatticeAddress<R>): TileFace<R> {
		const face = this.byKey.get(
			this.representativeKey(address.representative)
		);
		if (!face) {
			throw new Error('Unknown face representative.');
		}
		return face;
	}

	/** Translate in lattice coordinates without changing the face orbit. */
	translateLattice(
		address: LatticeAddress<R>,
		offset: Vector
	): LatticeAddress<R> {
		return {
			...address,
			x: address.x + offset.dx,
			y: address.y + offset.dy,
		};
	}

	/**
	 * Convert a lattice offset to a vector in the embedding plane.
	 *
	 * @remarks
	 * For basis vectors `a` and `b`, the displacement is `dx * a + dy * b`.
	 * For example, one step along the second hexagonal period moves the
	 * center one drawing unit right and three down.
	 */
	displacement(offset: Vector): Vector {
		const [a, b] = this.basis;
		return a.scale(offset.dx).add(b.scale(offset.dy));
	}

	/** The translated face center in the embedding plane. */
	center(address: LatticeAddress<R>): Point {
		return this.representative(address).center.add(
			this.displacement(new Vector(address.x, address.y))
		);
	}
}

function cross(a: Vector, b: Vector) {
	return a.dx * b.dy - a.dy * b.dx;
}

function integerPoint(value: PointLike) {
	const point = Point.from(value);
	if (!Number.isSafeInteger(point.x) || !Number.isSafeInteger(point.y)) {
		throw new Error('Expected integer tile coordinates.');
	}
	return point;
}

interface BuildingFace<R> extends TileFace<R> {
	boundary: Translated<TileDirectedEdge<R>>[];
}

interface BuildingVertex<R> extends TileVertex<R> {
	outgoingEdges: Translated<TileDirectedEdge<R>>[];
}

interface Segment<R> {
	face: BuildingFace<R>;
	from: Translated<BuildingVertex<R>>;
	to: Translated<BuildingVertex<R>>;
	reverseKey: string;
}

function residue(n: number, modulus: number) {
	const remainder = n % modulus;
	return remainder < 0 ? remainder + modulus : remainder;
}

/** Cache graph elements by translation orbit, keeping the first placement as representative. */
class FundamentalDomainBuilder<R> {
	readonly #vertices = new Map<string, BuildingVertex<R>>();
	readonly #vertexPlacements = new Map<
		string,
		Translated<BuildingVertex<R>>
	>();
	readonly #segments = new Map<string, Segment<R>>();
	readonly #directedEdges = new Map<
		string,
		Translated<TileDirectedEdge<R>>
	>();
	readonly #edges: TileEdge<R>[] = [];

	constructor(
		private readonly a: Vector,
		private readonly b: Vector,
		private readonly determinant: number
	) {}

	/** Shared corners reuse the placement as well as the orbit representative. */
	private getVertex(point: Point) {
		return getOrCreate(this.#vertexPlacements, point.toString(), () =>
			this.placeVertex(point)
		);
	}

	/**
	 * Cramer's rule gives the coordinates of p in the period basis as
	 * (p x b, a x p) / det(a, b). A translation changes each numerator by
	 * a multiple of the determinant, so the two residues identify the orbit.
	 */
	private placeVertex(point: Point): Translated<BuildingVertex<R>> {
		const p = point.subtract(Point.origin);
		const modulus = Math.abs(this.determinant);
		const x = residue(cross(p, this.b), modulus);
		const y = residue(cross(this.a, p), modulus);
		const key = `${x},${y}`;
		const representative = getOrCreate(this.#vertices, key, () => ({
			point,
			outgoingEdges: [],
		}));
		const delta = point.subtract(representative.point);
		const offset = new Vector(
			cross(delta, this.b) / this.determinant,
			cross(this.a, delta) / this.determinant
		);
		return { representative, offset };
	}

	/** The start orbit and full displacement distinguish even loops in the quotient. */
	addSegment(face: BuildingFace<R>, start: Point, end: Point) {
		const from = this.getVertex(start);
		const to = this.getVertex(end);
		const key = `${from.representative.point}:${end.subtract(start)}`;
		const reverseKey = `${to.representative.point}:${start.subtract(end)}`;
		if (this.#segments.has(key)) {
			throw new Error(
				`Duplicate boundary segment from ${start} to ${end}; expected a reverse edge.`
			);
		}
		this.#segments.set(key, { face, from, to, reverseKey });
	}

	/**
	 * Populate clockwise face boundaries in input order. Index all segments
	 * first so both incident faces are known when an edge is created.
	 *
	 * @see [From polygons to a graph](../../../README.md#from-polygons-to-a-graph)
	 */
	compileIncidence() {
		for (const [key, segment] of this.#segments) {
			segment.face.boundary.push(this.getDirectedEdge(key, segment));
		}
		return {
			vertices: [...this.#vertices.values()],
			edges: this.#edges,
			directedEdges: [...this.#directedEdges.values()].map(
				(entry) => entry.representative
			),
		};
	}

	/** Cache both directions together so they always share one undirected edge. */
	private getDirectedEdge(
		key: string,
		{ from, to, face, reverseKey }: Segment<R>
	) {
		const cached = this.#directedEdges.get(key);
		if (cached) {
			return cached;
		}
		const other = this.#segments.get(reverseKey);
		if (!other) {
			throw new Error(`Missing reverse edge for ${key}.`);
		}
		// Place the opposite segment's end at this segment's start.
		const offset = from.offset.subtract(other.to.offset);
		const rightFace = { representative: face, offset: Vector.zero };
		const leftFace = { representative: other.face, offset };
		const traversal = createDirectedEdge(from, to, rightFace, leftFace);
		this.#edges.push(traversal.edge);
		// Incidences back to the edge undo the translations to its faces and endpoints.
		from.representative.outgoingEdges.push({
			representative: traversal,
			offset: from.offset.negate(),
		});
		to.representative.outgoingEdges.push({
			representative: traversal.inverse,
			offset: to.offset.negate(),
		});
		const placed = { representative: traversal, offset: Vector.zero };
		this.#directedEdges.set(key, placed);
		this.#directedEdges.set(reverseKey, {
			representative: traversal.inverse,
			offset: offset.negate(),
		});
		return placed;
	}
}

function createDirectedEdge<R>(
	from: Translated<TileVertex<R>>,
	to: Translated<TileVertex<R>>,
	rightFace: Translated<TileFace<R>>,
	leftFace: Translated<TileFace<R>>
): TileDirectedEdge<R> {
	const forward: TileDirectedEdge<R> = {
		from,
		to,
		rightFace,
		leftFace,
		get edge() {
			return edge;
		},
		get inverse() {
			return reverse;
		},
	};
	const reverse: TileDirectedEdge<R> = {
		from: to,
		to: from,
		rightFace: leftFace,
		leftFace: rightFace,
		get edge() {
			return edge;
		},
		get inverse() {
			return forward;
		},
	};
	const edge: TileEdge<R> = {
		vertices: [from, to],
		faces: [rightFace, leftFace],
		asDirectedEdge: () => forward,
	};
	return forward;
}
