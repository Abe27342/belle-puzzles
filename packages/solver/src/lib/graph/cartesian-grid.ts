import { getOrCreate } from '../utils.js';
import type { LatticeAddress } from '../lattice-address.js';
import {
	LatticePatchBase,
	LatticeFace,
	LatticeVertex,
	LatticeEdge,
	LatticeDirectedEdge,
} from './lattice-graph.js';
import { squareTiling } from './tilings.js';
import { Point, PointLike, Vector, VectorLike } from './point.js';

export { Point, Vector };
export type { PointLike, VectorLike };

export interface FaceGridSizeProps {
	faceWidth: number;
	faceHeight: number;
}

export interface VertexGridSizeProps {
	vertexWidth: number;
	vertexHeight: number;
}

export type GridSizeProps = FaceGridSizeProps | VertexGridSizeProps;

/**
 * How grid coordinates are interpreted.
 *
 * `singleGrid` coordinates index one grid: vertices have integer coordinates,
 * faces have integer coordinates, and edge coordinates may use half-integers.
 * `doubleGrid` coordinates use the expanded coordinate system, where vertices
 * use even/even centers, faces use odd/odd centers, and edges use a
 * singly-odd center.
 */
export type GridInterpretation = 'singleGrid' | 'doubleGrid';

export interface CartesianGraphTypes {
	coord: Point;
	vertex: GridVertex;
	edge: GridEdge;
	directedEdge: GridDirectedEdge;
	face: GridFace;
}

export class Direction {
	public static readonly N = new Vector(0, -2);
	public static readonly S = new Vector(0, 2);
	public static readonly E = new Vector(2, 0);
	public static readonly W = new Vector(-2, 0);
	public static readonly NE = new Vector(2, -2);
	public static readonly NW = new Vector(-2, -2);
	public static readonly SE = new Vector(2, 2);
	public static readonly SW = new Vector(-2, 2);

	public static readonly cardinals = [
		Direction.N,
		Direction.S,
		Direction.E,
		Direction.W,
	];
	public static readonly interCardinals = [
		Direction.NE,
		Direction.NW,
		Direction.SE,
		Direction.SW,
	];
}

/**
 * A rectangular patch of the square tiling. `translate` takes a displacement
 * in doubled coordinates; `translateLattice` takes whole square steps.
 *
 * Centers use an expanded coordinate system from (0,0) through
 * (2*faceWidth,2*faceHeight), inclusive.
 *
 * - Vertices are at even/even centers.
 * - Horizontal/vertical edges are at even/odd or odd/even centers.
 * - Faces are at odd/odd centers.
 */
export class CartesianGridGraph extends LatticePatchBase<
	never,
	CartesianGraphTypes
> {
	#polyominoCache = new Map<string, GridPolyomino>();

	public readonly faceWidth: number;
	public readonly faceHeight: number;
	public readonly vertexWidth: number;
	public readonly vertexHeight: number;

	public constructor(dimensions: GridSizeProps) {
		const width =
			'faceWidth' in dimensions
				? dimensions.faceWidth
				: dimensions.vertexWidth - 1;
		const height =
			'faceHeight' in dimensions
				? dimensions.faceHeight
				: dimensions.vertexHeight - 1;
		if (
			!Number.isSafeInteger(width) ||
			!Number.isSafeInteger(height) ||
			width < 0 ||
			height < 0
		) {
			throw new Error('Expected nonnegative integer face dimensions.');
		}
		super(squareTiling, rectangle(width, height), {
			face: GridFace,
			vertex:
				width && height
					? GridVertex
					: class extends GridVertex {
							override isInBounds() {
								const { x, y } = this.coord();
								return (
									x >= 0 &&
									y >= 0 &&
									x <= width &&
									y <= height
								);
							}
					  },
			edge:
				width && height
					? GridEdge
					: class extends GridEdge {
							override isInBounds() {
								return this.vertices.every((v) =>
									v.isInBounds()
								);
							}
					  },
			directedEdge: GridDirectedEdge,
		});
		this.faceWidth = width;
		this.faceHeight = height;
		this.vertexWidth = width + 1;
		this.vertexHeight = height + 1;
	}

	// A single row or column of vertices has no faces to induce its graph.
	override *vertices(): Generator<GridVertex> {
		if (this.faceWidth && this.faceHeight) {
			yield* super.vertices();
			return;
		}
		for (let i = 0; i <= this.faceWidth + this.faceHeight; i++) {
			yield this.getVertex(this.faceWidth ? [i, 0] : [0, i]);
		}
	}

	override *edges(): Generator<GridEdge> {
		if (this.faceWidth && this.faceHeight) {
			yield* super.edges();
			return;
		}
		let previous: GridVertex | undefined;
		for (const vertex of this.vertices()) {
			if (previous) {
				yield this.getEdge(previous, vertex);
			}
			previous = vertex;
		}
	}

	public getFromCenter(coord: PointLike): GridVertex | GridFace | GridEdge {
		const [x, y] = coord;
		if (x % 2 === 0 && y % 2 === 0) {
			return this.getVertex(coord, 'doubleGrid');
		}
		if (x % 2 !== 0 && y % 2 !== 0) {
			return this.getFace(coord, 'doubleGrid');
		}
		return x % 2 === 0
			? this.getEdge([x, y - 1], [x, y + 1], 'doubleGrid')
			: this.getEdge([x - 1, y], [x + 1, y], 'doubleGrid');
	}

	override getFace(
		coord: PointLike | LatticeAddress,
		interpretation: GridInterpretation = 'singleGrid'
	): GridFace {
		const { x, y } = 'x' in coord ? coord : Point.from(coord);
		return super.getFace(
			interpretation === 'singleGrid'
				? { x, y }
				: { x: (x - 1) / 2, y: (y - 1) / 2 }
		);
	}

	getVertex(
		coord: PointLike,
		interpretation: GridInterpretation = 'singleGrid'
	): GridVertex {
		const [x, y] = coord;
		const offset =
			interpretation === 'singleGrid'
				? new Vector(x, y)
				: new Vector(x / 2, y / 2);
		return this.geometry.vertex(squareTiling.vertices[0], offset);
	}

	getEdge(
		start: PointLike | GridVertex,
		end: PointLike | GridVertex,
		interpretation: GridInterpretation = 'singleGrid'
	): GridEdge {
		return this.getDirectedEdge(start, end, interpretation).toUndirected();
	}

	getDirectedEdge(
		from: PointLike | GridVertex,
		to: PointLike | GridVertex,
		interpretation: GridInterpretation = 'singleGrid'
	): GridDirectedEdge {
		const a = this.#normalizeToCoord(from, interpretation);
		const b = this.#normalizeToCoord(to, interpretation);
		const delta = b.subtract(a);
		// The top, right, bottom and left sides run clockwise in this order.
		const side = [
			Direction.E,
			Direction.S,
			Direction.W,
			Direction.N,
		].findIndex((d) => d.equals(delta));
		if (side === -1) {
			throw new Error(`Expected adjacent grid vertices: ${a}, ${b}`);
		}
		const { representative } = squareTiling.faces[0].boundary[side];
		const start = representative.from;
		const offset = latticeOffset(
			a.subtract(start.representative.point)
		).subtract(start.offset);
		return this.geometry.directedEdge(representative, offset);
	}

	public isPointInBounds(p: Point, interpretation: GridInterpretation) {
		const [x, y] = this.#normalizeToCoord(p, interpretation);
		return (
			0 <= x &&
			x < 2 * this.faceWidth + 1 &&
			0 <= y &&
			y < 2 * this.faceHeight + 1
		);
	}

	/** Rows from top to bottom, each containing its faces from left to right. */
	public *faceRows(): Iterable<readonly GridFace[]> {
		for (let y = 0; y < this.faceHeight; y++) {
			yield Array.from({ length: this.faceWidth }, (_, x) =>
				this.getFace([x, y])
			);
		}
	}

	/** Columns from left to right, each containing its faces from top to bottom. */
	public *faceColumns(): Iterable<readonly GridFace[]> {
		for (let x = 0; x < this.faceWidth; x++) {
			yield Array.from({ length: this.faceHeight }, (_, y) =>
				this.getFace([x, y])
			);
		}
	}

	public getPolyomino(
		pointLikes: PointLike[],
		interpretation: GridInterpretation = 'singleGrid'
	): GridPolyomino {
		let points = pointLikes.map((p) => Point.from(p));
		if (interpretation === 'singleGrid') {
			points = points.map((p) => new Point(p.x * 2 + 1, p.y * 2 + 1));
		}
		const newlyConstructed = new GridPolyomino(points, this);
		return getOrCreate(
			this.#polyominoCache,
			newlyConstructed.toString(),
			() => newlyConstructed
		);
	}

	/**
	 * Yields all unique single-polyomino placements of the given shape on the grid.
	 * Only relative deltas between points in the provided shape are relevant.
	 *
	 * The returned polyomino placements correspond to placing the shape on faces of the grid.
	 */
	public *polyominos(
		shape: PointLike[],
		interpretation: GridInterpretation,
		options?: PlacementOptions
	): Iterable<GridPolyomino> {
		for (const poly of orientations(
			this.getPolyomino(shape, interpretation),
			options
		)) {
			for (
				let dx = 1;
				poly.right + dx < this.faceWidth * 2 + 1;
				dx += 2
			) {
				for (
					let dy = 1;
					poly.bottom + dy < this.faceHeight * 2 + 1;
					dy += 2
				) {
					yield poly.translate(new Vector(dx, dy));
				}
			}
		}
	}

	#normalizeToCoord(
		input: PointLike | GridVertex,
		interpretation: GridInterpretation
	): Point {
		if (input instanceof GridVertex) {
			return input.center;
		}
		const point = Point.from(input);
		return interpretation === 'singleGrid'
			? new Point(point.x * 2, point.y * 2)
			: point;
	}
}

const compareCoords = (start: Point, end: Point) => {
	if (start[0] < end[0]) {
		return -1;
	}
	if (start[0] > end[0]) {
		return 1;
	}
	if (start[1] < end[1]) {
		return -1;
	}
	if (start[1] > end[1]) {
		return 1;
	}
	return 0;
};

function* rectangle(width: number, height: number) {
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			yield { x, y };
		}
	}
}

function latticeOffset(vector: Vector) {
	return vector.scale(0.5);
}

export class GridVertex extends LatticeVertex<never, CartesianGraphTypes> {
	get center() {
		return this.point;
	}
	coord(interpretation: GridInterpretation = 'singleGrid') {
		const point = this.center;
		return interpretation === 'singleGrid'
			? new Point(point.x / 2, point.y / 2)
			: point;
	}
	translate(vector: Vector): GridVertex {
		return this.translateLattice(latticeOffset(vector));
	}
	get up() {
		return this.translate(Direction.N);
	}
	get down() {
		return this.translate(Direction.S);
	}
	get left() {
		return this.translate(Direction.W);
	}
	get right() {
		return this.translate(Direction.E);
	}
	compare(other: GridVertex) {
		return compareCoords(this.center, other.center);
	}
	override toString() {
		return `(${this.center})`;
	}
}

export class GridFace extends LatticeFace<never, CartesianGraphTypes> {
	coord(interpretation: GridInterpretation = 'singleGrid') {
		return interpretation === 'singleGrid'
			? new Point(this.address.x, this.address.y)
			: this.center;
	}
	translate(vector: Vector): GridFace {
		return this.translateLattice(latticeOffset(vector));
	}
	get up() {
		return this.translate(Direction.N);
	}
	get down() {
		return this.translate(Direction.S);
	}
	get left() {
		return this.translate(Direction.W);
	}
	get right() {
		return this.translate(Direction.E);
	}
	get namedEdges() {
		const [top, right, bottom, left] = this.incidentEdges();
		return { top, right, bottom, left };
	}
	compare(other: GridFace) {
		return compareCoords(this.center, other.center);
	}
	toString() {
		return `(${this.address.x}, ${this.address.y})`;
	}
}

export class GridEdge extends LatticeEdge<never, CartesianGraphTypes> {
	get center() {
		const [a, b] = this.vertices;
		return Point.center(a.center, b.center);
	}
	coord(interpretation: GridInterpretation = 'singleGrid') {
		const point = this.center;
		return interpretation === 'singleGrid'
			? new Point(point.x / 2, point.y / 2)
			: point;
	}
	get isHorizontal() {
		return this.center.y % 2 === 0;
	}
	isOnBoundary() {
		return this.incidentFaces().length === 1;
	}
	translate(vector: Vector): GridEdge {
		const { x, y } = this.center.add(vector);
		const face = this.geometry.face(
			squareTiling.faces[0],
			new Vector(Math.floor(x / 2), Math.floor(y / 2))
		);
		if (x % 2 === 0 && Math.abs(y % 2) === 1) {
			return face.namedEdges.left;
		}
		if (y % 2 === 0 && Math.abs(x % 2) === 1) {
			return face.namedEdges.top;
		}
		throw new Error(`Expected edge at ${x},${y}`);
	}
	bearingFrom(incident: GridVertex | GridFace): Vector {
		if (![...incident.incidentEdges()].includes(this)) {
			throw new Error(
				`Edge is not incident to the given vertex/face: ${incident}`
			);
		}
		return this.center.subtract(incident.center);
	}
	toString() {
		return `edge(${this.center})`;
	}
}

export class GridDirectedEdge extends LatticeDirectedEdge<
	never,
	CartesianGraphTypes
> {
	get vertices(): [GridVertex, GridVertex] {
		return [this.from, this.to];
	}
	get center() {
		return Point.center(this.from.center, this.to.center);
	}
	translate(vector: Vector): GridDirectedEdge {
		return this.translateLattice(latticeOffset(vector));
	}
	toString() {
		return `(${this.from}->${this.to})`;
	}
}

/**
 * Represents a placed polyomino on some grid.
 */
export class GridPolyomino {
	readonly #points: Point[] = [];
	readonly #setPoints = new Set<string>();

	readonly #top: number;
	readonly #left: number;
	readonly #bottom: number;
	readonly #right: number;

	readonly #grid: CartesianGridGraph;

	constructor(points: Iterable<Point>, grid: CartesianGridGraph) {
		this.#grid = grid;
		let minX = Infinity;
		let minY = Infinity;
		let maxX = -Infinity;
		let maxY = -Infinity;

		for (const point of points) {
			const key = point.toString();
			if (this.#setPoints.has(key)) {
				throw new Error('GridPolyomino requires unique points.');
			}

			this.#setPoints.add(key);
			this.#points.push(point);

			minX = Math.min(minX, point.x);
			maxX = Math.max(maxX, point.x);
			minY = Math.min(minY, point.y);
			maxY = Math.max(maxY, point.y);
		}

		this.#top = minY;
		this.#left = minX;
		this.#bottom = maxY;
		this.#right = maxX;

		this.#points.sort((a, b) => a.compare(b));
	}

	public get points(): ReadonlyArray<Point> {
		return this.#points;
	}

	public get faces(): ReadonlyArray<GridFace> {
		return this.#points.map((p) => this.#grid.getFace(p, 'doubleGrid'));
	}

	/**
	 * Top coordinate of the bounding box for this polyomino, in doubled coordinate space.
	 */
	public get top() {
		return this.#top;
	}

	/**
	 * Left coordinate of the bounding box for this polyomino, in doubled coordinate space.
	 */
	public get left() {
		return this.#left;
	}

	/**
	 * Bottom coordinate of the bounding box for this polyomino, in doubled coordinate space.
	 */
	public get bottom() {
		return this.#bottom;
	}

	/**
	 * Right coordinate of the bounding box for this polyomino, in doubled coordinate space.
	 */
	public get right() {
		return this.#right;
	}

	public get size() {
		return this.#setPoints.size;
	}

	public get topLeft() {
		return new Point(this.left, this.top);
	}

	public get bottomRight() {
		return new Point(this.right, this.bottom);
	}

	public toString() {
		return `[${this.#points.map((point) => point.toString()).join(',')}]`;
	}

	public intersect(other: GridPolyomino): GridPolyomino {
		const smaller = this.size < other.size ? this : other;
		const larger = this.size < other.size ? other : this;
		return this.#grid.getPolyomino(
			smaller.#points.filter((p) => larger.#setPoints.has(p.toString())),
			'doubleGrid'
		);
	}

	public union(other: GridPolyomino): GridPolyomino {
		return this.#grid.getPolyomino(
			[
				...this.#points,
				...other.#points.filter(
					(p) => !this.#setPoints.has(p.toString())
				),
			],
			'doubleGrid'
		);
	}

	public translate(v: Vector): GridPolyomino {
		return this.#grid.getPolyomino(
			this.#points.map((p) => p.add(v)),
			'doubleGrid'
		);
	}

	public isInBounds(): boolean {
		for (const point of this.#points) {
			if (!this.#grid.isPointInBounds(point, 'doubleGrid')) {
				return false;
			}
		}

		return true;
	}

	public equals(other: GridPolyomino) {
		return this.toString() === other.toString();
	}

	/** Yield unique placements of the shape wholly contained in this polyomino. */
	public *placementsForShape(
		shape: GridPolyomino,
		options?: PlacementOptions
	): Iterable<GridPolyomino> {
		for (const oriented of orientations(shape, options)) {
			// Try anchoring the first point of the oriented shape to each cell in this polyomino.
			// This is a valid placement iff all the remaining cell positions of the shape, when offset, lie within this polyomino.
			const anchor = oriented.points[0];
			// minimum and maximum values for the cell in this polyomino that `anchor` gets assigned to.
			// Coordinates outside these values are impossible by bounding box heuristics.
			const minX = this.left + (anchor.x - oriented.left);
			const maxX = this.right - (oriented.right - anchor.x);
			const minY = this.top + (anchor.y - oriented.top);
			const maxY = this.bottom - (oriented.bottom - anchor.y);
			for (const cell of this.points) {
				if (
					cell.x < minX ||
					cell.x > maxX ||
					cell.y < minY ||
					cell.y > maxY
				) {
					continue;
				}
				const offset = cell.subtract(anchor);
				if (
					oriented.points.every((p) =>
						this.#setPoints.has(p.add(offset).toString())
					)
				) {
					yield this.#grid.getPolyomino(
						oriented.points.map((p) => p.add(offset)),
						'doubleGrid'
					);
				}
			}
		}
	}

	/**
	 * Rotates this polyomino 90 degrees counterclockwise about the center of its bounding box.
	 */
	public rotate90(): GridPolyomino {
		const center = Point.center(this.topLeft, this.bottomRight);
		return this.#grid.getPolyomino(
			this.#points.map((p) => p.rotate90About(center)),
			'doubleGrid'
		);
	}

	/**
	 * Inverts this polyomino about the vertical line through the midpoint of its bounding box.
	 */
	public flip(): GridPolyomino {
		const centerX = (this.left + this.right) / 2;
		return this.#grid.getPolyomino(
			this.#points.map((p) => new Point(2 * centerX - p.x, p.y)),
			'doubleGrid'
		);
	}
}

interface PlacementOptions {
	allowRotations: boolean;
	allowReflections: boolean;
}

/** Unique orientations normalized to a bounding box starting at (0, 0). */
function orientations(
	shape: GridPolyomino,
	options: PlacementOptions = { allowRotations: true, allowReflections: true }
): Iterable<GridPolyomino> {
	if (!shape.size) {
		throw new Error('Cannot place an empty polyomino.');
	}
	const normalizeToOrigin = (poly: GridPolyomino) => {
		const shift = Point.origin.subtract(poly.topLeft);
		return shift.equals(Vector.zero) ? poly : poly.translate(shift);
	};
	const base = normalizeToOrigin(shape);
	for (const point of base.points) {
		if (point.x % 2 !== 0 || point.y % 2 !== 0) {
			throw new Error(
				'Polyomino points must refer to same grid object type (face / vertex)'
			);
		}
	}

	const uniqueShapes = new Map<string, GridPolyomino>();
	const addShape = (poly: GridPolyomino) => {
		const normalized = normalizeToOrigin(poly);
		uniqueShapes.set(normalized.toString(), normalized);
	};
	const addRotations = (poly: GridPolyomino) => {
		let current = poly;
		for (let i = 1; i < 4; i++) {
			current = current.rotate90();
			addShape(current);
		}
	};

	addShape(base);
	if (options.allowRotations) {
		addRotations(base);
	}

	if (options.allowReflections) {
		const reflected = base.flip();
		addShape(reflected);
		if (options.allowRotations) {
			addRotations(reflected);
		}
	}
	return uniqueShapes.values();
}

/**
 * The five free tetrominoes, in doubled coordinates.
 */
export const TetronimoShapes = {
	O: [new Point(0, 0), new Point(2, 0), new Point(0, 2), new Point(2, 2)],
	L: [new Point(0, 0), new Point(0, 2), new Point(0, 4), new Point(2, 4)],
	T: [new Point(0, 0), new Point(2, 0), new Point(4, 0), new Point(2, 2)],
	straight: [
		new Point(0, 0),
		new Point(2, 0),
		new Point(4, 0),
		new Point(6, 0),
	],
	skew: [new Point(0, 0), new Point(2, 0), new Point(2, 2), new Point(4, 2)],
};
