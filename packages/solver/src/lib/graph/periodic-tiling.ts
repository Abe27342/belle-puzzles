import type { LatticeAddress } from '../lattice-address.js';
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
	}: PeriodicTilingDefinition<R>) {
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

		const faces: TileFace<R>[] = [];
		const segments: Segment<R>[] = [];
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
			faces.push(face);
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
				segments.push({ face, start, end });
			}
			if (twiceArea <= 0) {
				throw new Error(
					'Expected a clockwise polygon with positive area.'
				);
			}
			domainArea += twiceArea / 2;
		}
		this.faces = faces;
		const { vertices, edges } = compileIncidence(segments, (delta) => {
			// Use Kramer's rule to solve the system
			// delta = x*a + y*b.
			// This solves for the coordinates with respect to the [a, b] basis.
			// Only allow integral solutions.
			const x = cross(delta, b);
			const y = cross(a, delta);
			return x % determinant === 0 && y % determinant === 0
				? new Vector(x / determinant, y / determinant)
				: undefined;
		});
		if (domainArea !== Math.abs(determinant)) {
			throw new Error(
				'Tile areas must sum to the area of one period parallelogram.'
			);
		}
		this.vertices = vertices;
		this.edges = edges;
		this.directedEdges = edges.flatMap((edge) => {
			const traversal = edge.asDirectedEdge();
			return [traversal, traversal.inverse];
		});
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
	translate(address: LatticeAddress<R>, offset: Vector): LatticeAddress<R> {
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

interface Segment<R> {
	face: BuildingFace<R>;
	start: Point;
	end: Point;
}

/**
 * Build one vertex and edge per translation orbit and populate each face's
 * boundary in the order of its input segments.
 *
 * @remarks
 * Two corners share a vertex representative if a lattice translation maps
 * one to the other. Two clockwise boundary segments share an edge when a
 * single translation matches both endpoints in reverse order. The offsets
 * on the resulting references record which copies meet.
 *
 * @param periodOffset - Convert a displacement in the embedding plane to
 * integer lattice coordinates, or return `undefined` if it is not a period.
 *
 * @see [From polygons to a graph](../../../README.md#from-polygons-to-a-graph)
 */
function compileIncidence<R>(
	segments: Segment<R>[],
	periodOffset: (delta: Vector) => Vector | undefined
) {
	const vertices: {
		point: Point;
		outgoingEdges: Translated<TileDirectedEdge<R>>[];
	}[] = [];
	const edges: TileEdge<R>[] = [];
	const placements = new Map<Segment<R>, Translated<TileDirectedEdge<R>>>();

	function vertexAt(point: Point) {
		for (const representative of vertices) {
			const offset = periodOffset(point.subtract(representative.point));
			if (offset) {
				return { representative, offset };
			}
		}
		const representative = {
			point,
			outgoingEdges: new Array<Translated<TileDirectedEdge<R>>>(),
		};
		vertices.push(representative);
		return { representative, offset: Vector.zero };
	}

	function reverseOf({ start, end }: Segment<R>) {
		const matches = [];
		for (const other of segments) {
			const delta = start.subtract(other.end);
			if (delta.equals(end.subtract(other.start))) {
				const offset = periodOffset(delta);
				if (offset) {
					matches.push({ other, offset });
				}
			}
		}
		if (matches.length !== 1 || placements.has(matches[0].other)) {
			throw new Error(
				`Expected exactly one reverse edge for ${start} to ${end}.`
			);
		}
		return matches[0];
	}

	for (const segment of segments) {
		const placed = placements.get(segment);
		if (placed) {
			segment.face.boundary.push(placed);
			continue;
		}
		const { other, offset } = reverseOf(segment);
		const from = vertexAt(segment.start);
		const to = vertexAt(segment.end);
		const rightFace = { representative: segment.face, offset: Vector.zero };
		const leftFace = { representative: other.face, offset };
		const traversal = createDirectedEdge(from, to, rightFace, leftFace);
		edges.push(traversal.edge);
		// Incidences back to the edge undo the translations to its faces and endpoints.
		from.representative.outgoingEdges.push({
			representative: traversal,
			offset: from.offset.negate(),
		});
		to.representative.outgoingEdges.push({
			representative: traversal.inverse,
			offset: to.offset.negate(),
		});
		segment.face.boundary.push({
			representative: traversal,
			offset: Vector.zero,
		});
		placements.set(other, {
			representative: traversal.inverse,
			offset: offset.negate(),
		});
	}
	return { vertices, edges };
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
