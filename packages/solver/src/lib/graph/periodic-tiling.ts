import type { LatticeAddress } from '../lattice-address.js';
import { Point, Vector, type PointLike, type VectorLike } from './point.js';

/** One polygon per translation orbit, clockwise in the y-down embedding. */
export interface Tile<R = never> {
	readonly address: LatticeAddress<R>;
	readonly center: PointLike;
	readonly corners: readonly PointLike[];
}

export interface PeriodicTilingDefinition<R = never> {
	readonly basis: readonly [VectorLike, VectorLike];
	readonly fundamentalDomain: readonly Tile<R>[];
	/** Identify a face orbit by value, independently of its translation. */
	readonly representativeKey: (address: LatticeAddress<R>) => string;
}

/** An incidence in the quotient graph. Offsets count basis steps, not drawing units. */
export interface Translated<T> {
	readonly representative: T;
	readonly offset: Vector;
}

/** Corner orbit, with outgoing edges placed at this particular corner. */
export interface TileVertex<R = never> {
	readonly point: Point;
	readonly outgoingEdges: readonly Translated<TileDirectedEdge<R>>[];
}

/** Face orbit with its clockwise boundary, including translations across periods. */
export interface TileFace<R = never> {
	readonly address: LatticeAddress<R>;
	readonly center: Point;
	readonly boundary: readonly Translated<TileDirectedEdge<R>>[];
}

/** Both directions share their undirected edge's placement, so inversion needs no offset. */
export interface TileDirectedEdge<R = never> {
	readonly from: Translated<TileVertex<R>>;
	readonly to: Translated<TileVertex<R>>;
	readonly leftFace: Translated<TileFace<R>>;
	readonly rightFace: Translated<TileFace<R>>;
	readonly edge: TileEdge<R>;
	readonly inverse: TileDirectedEdge<R>;
}

/** A segment orbit, represented at the first occurrence in a face boundary. */
export interface TileEdge<R = never> {
	readonly vertices: readonly [
		Translated<TileVertex<R>>,
		Translated<TileVertex<R>>
	];
	readonly faces: readonly [Translated<TileFace<R>>, Translated<TileFace<R>>];
	readonly forward: TileDirectedEdge<R>;
	readonly reverse: TileDirectedEdge<R>;
}

/**
 * A finite description of an infinite edge-to-edge tiling by translations.
 *
 * @remarks
 * Supply integer coordinates and one clockwise polygon per face orbit.
 * The polygons must tile the plane. Construction checks edge pairing and
 * area, not arbitrary polygon intersections. Follow a translated reference by
 * adding its offset to the current placement, even for a self-incidence.
 */
export class PeriodicTiling<R = never> {
	readonly basis: readonly [Vector, Vector];
	readonly faces: readonly TileFace<R>[];
	readonly vertices: readonly TileVertex<R>[];
	readonly edges: readonly TileEdge<R>[];
	readonly directedEdges: readonly TileDirectedEdge<R>[];
	private readonly byKey = new Map<string, TileFace<R>>();
	private readonly representativeKey: (address: LatticeAddress<R>) => string;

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
		for (const { address, center, corners } of fundamentalDomain) {
			const key = representativeKey(address);
			if (address.x !== 0 || address.y !== 0 || this.byKey.has(key)) {
				throw new Error('Expected one origin tile per face orbit.');
			}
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
			// Solve delta = x*a + y*b. Only integral solutions identify copies.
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
		this.directedEdges = edges.flatMap((edge) => [
			edge.forward,
			edge.reverse,
		]);
	}

	/** Select the face at the origin with the same representative. */
	representative(address: LatticeAddress<R>): TileFace<R> {
		const face = this.byKey.get(this.representativeKey(address));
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

	/** Convert a lattice offset to a vector in the embedding plane. */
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
		const edge = createEdge(from, to, rightFace, leftFace);
		edges.push(edge);
		// Incidences back to the edge undo the translations to its faces and endpoints.
		from.representative.outgoingEdges.push({
			representative: edge.forward,
			offset: from.offset.negate(),
		});
		to.representative.outgoingEdges.push({
			representative: edge.reverse,
			offset: to.offset.negate(),
		});
		segment.face.boundary.push({
			representative: edge.forward,
			offset: Vector.zero,
		});
		placements.set(other, {
			representative: edge.reverse,
			offset: offset.negate(),
		});
	}
	return { vertices, edges };
}

function createEdge<R>(
	from: Translated<TileVertex<R>>,
	to: Translated<TileVertex<R>>,
	rightFace: Translated<TileFace<R>>,
	leftFace: Translated<TileFace<R>>
): TileEdge<R> {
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
		forward,
		reverse,
	};
	return edge;
}
