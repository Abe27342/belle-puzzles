import { getOrCreate } from '../utils.js';
import type { Edge, PlanarGraph, Vertex, Face, DirectedEdge } from './grid.js';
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
 * A {@link PlanarGraph} representation of a 2D cartesian grid.
 *
 * Centers use an expanded coordinate system from (0,0) through
 * (2*faceWidth,2*faceHeight), inclusive.
 *
 * - Vertices are at even/even centers.
 * - Horizontal/vertical edges are at even/odd or odd/even centers.
 * - Faces are at odd/odd centers.
 */
export class CartesianGridGraph implements PlanarGraph<CartesianGraphTypes> {
	#vertexCache = new Map<string, GridVertex>();
	#edgeCache = new Map<string, GridEdge>();
	#directedEdgeCache = new Map<string, GridDirectedEdge>();
	#faceCache = new Map<string, GridFace>();
	#polyominoCache = new Map<string, GridPolyomino>();

	public readonly faceWidth: number;
	public readonly faceHeight: number;
	public readonly vertexWidth: number;
	public readonly vertexHeight: number;

	public constructor(dimensions: GridSizeProps) {
		if ('faceWidth' in dimensions) {
			this.faceWidth = dimensions.faceWidth;
			this.faceHeight = dimensions.faceHeight;
		} else {
			this.vertexWidth = dimensions.vertexWidth;
			this.vertexHeight = dimensions.vertexHeight;
			this.faceWidth = dimensions.vertexWidth - 1;
			this.faceHeight = dimensions.vertexHeight - 1;
		}
		this.vertexWidth = this.faceWidth + 1;
		this.vertexHeight = this.faceHeight + 1;
	}

	public getFromCenter(coord: PointLike): GridVertex | GridFace | GridEdge {
		const point = Point.from(coord);
		const [x, y] = point;
		const xEven = x % 2 === 0;
		const yEven = y % 2 === 0;
		if (xEven && yEven) {
			return this.getExpandedVertex(point);
		} else if (!xEven && !yEven) {
			return this.getExpandedFace(point);
		} else {
			const start = xEven ? new Point(x, y - 1) : new Point(x - 1, y);
			const end = xEven ? new Point(x, y + 1) : new Point(x + 1, y);
			return this.getExpandedEdge(start, end);
		}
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

	public *vertices(): Iterable<GridVertex> {
		for (let y = 0; y < this.vertexHeight; y++) {
			for (let x = 0; x < this.vertexWidth; x++) {
				yield this.getVertex(new Point(x, y), 'singleGrid');
			}
		}
	}

	public *faces(): Iterable<GridFace> {
		for (let y = 0; y < this.faceHeight; y++) {
			for (let x = 0; x < this.faceWidth; x++) {
				yield this.getFace(new Point(x, y), 'singleGrid');
			}
		}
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

	public *edges(): Iterable<GridEdge> {
		for (const vertex of this.vertices()) {
			if (vertex.right.isInBounds()) {
				yield this.getEdge(vertex, vertex.right);
			}

			if (vertex.down.isInBounds()) {
				yield this.getEdge(vertex, vertex.down);
			}
		}
	}

	public *directedEdges(): Iterable<GridDirectedEdge> {
		for (const vertex of this.vertices()) {
			for (const neighbor of vertex.neighbors()) {
				if (neighbor.isInBounds()) {
					yield this.getDirectedEdge(vertex, neighbor);
				}
			}
		}
	}

	public getVertex(
		coord: PointLike,
		interpretation: GridInterpretation = 'singleGrid'
	): GridVertex {
		const point = Point.from(coord);
		const center =
			interpretation === 'singleGrid'
				? new Point(point.x * 2, point.y * 2)
				: point;
		return this.getExpandedVertex(center);
	}

	private getExpandedVertex(point: Point): GridVertex {
		return getOrCreate(
			this.#vertexCache,
			point.toString(),
			() => new GridVertexImpl(point, this)
		);
	}

	/**
	 * @remarks
	 * Caches edge objects to allow reuse based on object identity.
	 */
	public getEdge(
		start: PointLike | GridVertex,
		end: PointLike | GridVertex,
		interpretation: GridInterpretation = 'singleGrid'
	): GridEdge {
		let normalizedStart = this.#normalizeToCoord(start, interpretation);
		let normalizedEnd = this.#normalizeToCoord(end, interpretation);
		return this.getExpandedEdge(normalizedStart, normalizedEnd);
	}

	private getExpandedEdge(start: Point, end: Point): GridEdge {
		return getOrCreate(
			this.#edgeCache,
			this.#getEdgeKey(start, end),
			() =>
				new GridEdgeImpl(
					this.getExpandedVertex(start),
					this.getExpandedVertex(end),
					this
				)
		);
	}

	public getDirectedEdge(
		from: PointLike | GridVertex,
		to: PointLike | GridVertex,
		interpretation: GridInterpretation = 'singleGrid'
	): GridDirectedEdge {
		let normalizedFrom = this.#normalizeToCoord(from, interpretation);
		let normalizedTo = this.#normalizeToCoord(to, interpretation);
		return this.getExpandedDirectedEdge(normalizedFrom, normalizedTo);
	}

	private getExpandedDirectedEdge(from: Point, to: Point): GridDirectedEdge {
		return getOrCreate(
			this.#directedEdgeCache,
			`${JSON.stringify(from)}->${JSON.stringify(to)}`,
			() =>
				new GridDirectedEdgeImpl(
					this.getExpandedVertex(from),
					this.getExpandedVertex(to),
					this
				)
		);
	}

	/**
	 * @returns The face whose top-left corner is at the given coordinate.
	 */
	public getFace(
		coord: PointLike,
		interpretation: GridInterpretation = 'singleGrid'
	): GridFace {
		const point = Point.from(coord);
		const center =
			interpretation === 'singleGrid'
				? new Point(point.x * 2 + 1, point.y * 2 + 1)
				: point;
		return this.getExpandedFace(center);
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

	private getExpandedFace(point: Point): GridFace {
		return getOrCreate(
			this.#faceCache,
			point.toString(),
			() => new GridFaceImpl(point, this)
		);
	}

	#normalizeToCoord(
		input: PointLike | GridVertex,
		interpretation: GridInterpretation
	): Point {
		if (input instanceof GridVertexImpl) {
			return input.center;
		}
		const point = Point.from(input as PointLike);
		return interpretation === 'singleGrid'
			? new Point(point.x * 2, point.y * 2)
			: point;
	}

	#getEdgeKey(start: Point, end: Point) {
		let normalizedStart = start;
		let normalizedEnd = end;
		if (compareCoords(normalizedStart, normalizedEnd) < 0) {
			[normalizedStart, normalizedEnd] = [normalizedEnd, normalizedStart];
		}
		return `${JSON.stringify(normalizedStart)}-${JSON.stringify(
			normalizedEnd
		)}`;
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

export interface GridVertex extends Vertex<CartesianGraphTypes> {
	center: Point;
	coord(interpretation?: GridInterpretation): Point;
	/**
	 * The vertex above this vertex. Can return out-of-bounds vertices.
	 */
	up: GridVertex;
	/**
	 * The vertex below this vertex. Can return out-of-bounds vertices.
	 */
	down: GridVertex;
	/**
	 * The vertex to the left of this vertex. Can return out-of-bounds vertices.
	 */
	left: GridVertex;
	/**
	 * The vertex to the right of this vertex. Can return out-of-bounds vertices.
	 */
	right: GridVertex;

	/**
	 * Compares this vertex with another vertex.
	 * @param other The other vertex to compare with.
	 * @returns A negative number if this vertex is less than the other, a positive number if greater, or 0 if equal.
	 */
	compare(other: GridVertex): number;

	/**
	 * Whether this vertex is within the bounds of the {@link CartesianGridGraph} it is part of.
	 */
	isInBounds(): boolean;

	translate(vector: Vector): GridVertex;
}

abstract class CartesianTranslatable<T> {
	abstract translate(vector: Vector): T;

	public get up() {
		return this.translate(Direction.N);
	}
	public get down() {
		return this.translate(Direction.S);
	}
	public get left() {
		return this.translate(Direction.W);
	}
	public get right() {
		return this.translate(Direction.E);
	}
}

class GridVertexImpl
	extends CartesianTranslatable<GridVertex>
	implements GridVertex
{
	#grid: CartesianGridGraph;
	constructor(public readonly center: Point, grid: CartesianGridGraph) {
		super();
		this.#grid = grid;
	}

	public get type(): 'vertex' {
		return 'vertex';
	}

	public *neighbors(): Iterable<GridVertex> {
		const predicate = (v: GridVertex) => v.isInBounds();

		if (predicate(this.up)) {
			yield this.up;
		}
		if (predicate(this.down)) {
			yield this.down;
		}
		if (predicate(this.left)) {
			yield this.left;
		}
		if (predicate(this.right)) {
			yield this.right;
		}
	}

	public *incidentEdges() {
		for (const neighbor of this.neighbors()) {
			yield this.#grid.getEdge(this, neighbor);
		}
	}

	public *outgoingEdges() {
		for (const neighbor of this.neighbors()) {
			yield this.#grid.getDirectedEdge(this, neighbor);
		}
	}

	public *incomingEdges() {
		for (const neighbor of this.neighbors()) {
			yield this.#grid.getDirectedEdge(neighbor, this);
		}
	}

	public coord(interpretation: GridInterpretation = 'singleGrid'): Point {
		return interpretation === 'singleGrid'
			? new Point(this.center.x / 2, this.center.y / 2)
			: this.center;
	}

	public toString(): string {
		return `(${this.center.x},${this.center.y})`;
	}

	public compare(other: GridVertex): number {
		return compareCoords(this.center, other.center);
	}

	public isInBounds(): boolean {
		return this.#grid.isPointInBounds(
			this.coord('doubleGrid'),
			'doubleGrid'
		);
	}

	public translate(vector: Vector): GridVertex {
		const point = this.center.add(vector);
		const vertex = this.#grid.getFromCenter(point);
		if (vertex.type !== 'vertex') {
			throw new Error(`Expected vertex at ${point}`);
		}
		return vertex;
	}

	public *incidentFaces(): Iterable<GridFace> {
		const faces = new Set<GridFace>(
			Array.from(this.incidentEdges()).flatMap((e) =>
				Array.from(e.incidentFaces())
			)
		);

		for (const face of faces) {
			yield face;
		}
	}
}

export interface GridFace extends Face<CartesianGraphTypes> {
	center: Point;
	coord(interpretation?: GridInterpretation): Point;
	namedEdges: {
		top: GridEdge;
		bottom: GridEdge;
		left: GridEdge;
		right: GridEdge;
	};
	/**
	 * The face above this face. Can return out-of-bounds faces.
	 */
	up: GridFace;
	/**
	 * The face below this face. Can return out-of-bounds faces.
	 */
	down: GridFace;
	/**
	 * The face to the left of this face. Can return out-of-bounds faces.
	 */
	left: GridFace;
	/**
	 * The face to the right of this face. Can return out-of-bounds faces.
	 */
	right: GridFace;

	/**
	 * Compares this face with another face.
	 * @param other The other face to compare with.
	 * @returns A negative number if this face is less than the other, a positive number if greater, or 0 if equal.
	 */
	compare(other: GridFace): number;

	/**
	 * Whether this face is within the bounds of the {@link CartesianGridGraph} it is part of.
	 */
	isInBounds(): boolean;

	translate(vector: Vector): GridFace;
}

class GridFaceImpl extends CartesianTranslatable<GridFace> implements GridFace {
	#grid: CartesianGridGraph;
	constructor(public readonly center: Point, grid: CartesianGridGraph) {
		super();
		this.#grid = grid;
	}

	public get type(): 'face' {
		return 'face';
	}

	public coord(interpretation: GridInterpretation = 'singleGrid'): Point {
		return interpretation === 'singleGrid'
			? new Point((this.center.x - 1) / 2, (this.center.y - 1) / 2)
			: this.center;
	}

	public get namedEdges() {
		const indices = this.coord('singleGrid');
		const topLeft = this.#grid.getVertex(indices, 'singleGrid');
		const topRight = topLeft.right;
		const bottomLeft = topLeft.down;
		const bottomRight = topRight.down;

		const top = this.#grid.getEdge(topLeft, topRight);
		const bottom = this.#grid.getEdge(bottomLeft, bottomRight);
		const left = this.#grid.getEdge(topLeft, bottomLeft);
		const right = this.#grid.getEdge(topRight, bottomRight);

		return { top, bottom, left, right };
	}

	public *neighbors(): Iterable<GridFace> {
		const predicate = (v: GridFace) => v.isInBounds();

		if (predicate(this.up)) {
			yield this.up;
		}
		if (predicate(this.down)) {
			yield this.down;
		}
		if (predicate(this.left)) {
			yield this.left;
		}
		if (predicate(this.right)) {
			yield this.right;
		}
	}

	public *incidentVertices(): Iterable<GridVertex> {
		const indices = this.coord('singleGrid');
		const topLeft = this.#grid.getVertex(indices, 'singleGrid');
		const topRight = topLeft.right;
		const bottomLeft = topLeft.down;
		const bottomRight = topRight.down;

		yield topLeft;
		yield topRight;
		yield bottomLeft;
		yield bottomRight;
	}

	public *incidentEdges() {
		yield* Object.values(this.namedEdges);
	}

	public *boundary() {
		const topLeft = this.#grid.getVertex(this.coord());
		const topRight = topLeft.right;
		const bottomRight = topRight.down;
		const bottomLeft = topLeft.down;
		yield this.#grid.getDirectedEdge(topLeft, topRight);
		yield this.#grid.getDirectedEdge(topRight, bottomRight);
		yield this.#grid.getDirectedEdge(bottomRight, bottomLeft);
		yield this.#grid.getDirectedEdge(bottomLeft, topLeft);
	}

	public toString(): string {
		const indices = this.coord('singleGrid');
		return `(${indices.x}, ${indices.y})`;
	}

	public compare(other: GridFace): number {
		return compareCoords(this.center, other.center);
	}

	public isInBounds(): boolean {
		return this.#grid.isPointInBounds(
			this.coord('doubleGrid'),
			'doubleGrid'
		);
	}

	public translate(vector: Vector): GridFace {
		const point = this.center.add(vector);
		const face = this.#grid.getFromCenter(point);
		if (face.type !== 'face') {
			throw new Error(`Expected face at ${point}`);
		}
		return face;
	}
}

export interface GridEdge extends Edge<CartesianGraphTypes> {
	center: Point;
	coord(interpretation?: GridInterpretation): Point;

	translate(vector: Vector): GridEdge;

	isHorizontal: boolean;
	isOnBoundary(): boolean;

	bearingFrom(incident: GridVertex | GridFace): Vector;
}

class GridEdgeImpl implements GridEdge {
	#start: GridVertex;
	#end: GridVertex;
	#grid: CartesianGridGraph;

	constructor(start: GridVertex, end: GridVertex, grid: CartesianGridGraph) {
		if (start.compare(end) < 0) {
			this.#start = start;
			this.#end = end;
		} else {
			this.#start = end;
			this.#end = start;
		}
		this.#grid = grid;
	}

	public get center(): Point {
		return new Point(
			(this.#start.center.x + this.#end.center.x) / 2,
			(this.#start.center.y + this.#end.center.y) / 2
		);
	}

	public coord(interpretation: GridInterpretation = 'singleGrid'): Point {
		if (interpretation === 'doubleGrid') {
			return this.center;
		}
		if (this.isHorizontal) {
			return new Point(this.center.x / 2, this.center.y / 2);
		}
		return new Point(this.center.x / 2, this.center.y / 2);
	}

	public get type(): 'edge' {
		return 'edge';
	}

	public get vertices(): [GridVertex, GridVertex] {
		return [this.#start, this.#end];
	}

	public get isHorizontal(): boolean {
		return this.#start.center.y === this.#end.center.y;
	}

	public isOnBoundary(): boolean {
		if (this.isHorizontal) {
			return this.vertices.some((v) => {
				const coord = v.coord('singleGrid');
				return coord.y === 0 || coord.y === this.#grid.vertexHeight - 1;
			});
		} else {
			return this.vertices.some((v) => {
				const coord = v.coord('singleGrid');
				return coord.x === 0 || coord.x === this.#grid.vertexWidth - 1;
			});
		}
	}

	public *incidentFaces(): Iterable<GridFace> {
		const [a, b] = this.vertices;
		const aIndex = a.coord('singleGrid');
		const bIndex = b.coord('singleGrid');
		const minX = Math.min(aIndex.x, bIndex.x);
		const minY = Math.min(aIndex.y, bIndex.y);
		const afterFace = this.#grid.getFace(
			new Point(minX, minY),
			'singleGrid'
		);
		if (afterFace.isInBounds()) {
			yield afterFace;
		}

		const beforeIndex = this.isHorizontal
			? new Point(minX, minY - 1)
			: new Point(minX - 1, minY);
		const beforeFace = this.#grid.getFace(beforeIndex, 'singleGrid');
		if (beforeFace.isInBounds()) {
			yield beforeFace;
		}
	}

	public toString(): string {
		return `(${JSON.stringify(this.#start)}, ${JSON.stringify(this.#end)})`;
	}

	public *neighbors(): Iterable<GridEdge> {
		for (const [current, other] of [
			[this.#start, this.#end],
			[this.#end, this.#start],
		]) {
			for (const neighbor of current.neighbors()) {
				if (neighbor !== other) {
					yield this.#grid.getEdge(current, neighbor);
				}
			}
		}
	}
	public translate(vector: Vector): GridEdge {
		const translated = this.#grid.getFromCenter(this.center.add(vector));
		if (translated.type !== 'edge') {
			throw new Error(`Expected edge at ${translated.center}`);
		}
		return translated;
	}

	public bearingFrom(incident: GridVertex | GridFace): Vector {
		if (![...incident.incidentEdges()].includes(this)) {
			throw new Error(
				`Edge is not incident to the given vertex/face: ${incident}`
			);
		}
		return this.center.subtract(incident.center);
	}
}

export interface GridDirectedEdge extends DirectedEdge<CartesianGraphTypes> {
	translate(vector: Vector): GridDirectedEdge;

	center: Point;
}

class GridDirectedEdgeImpl implements GridDirectedEdge {
	#from: GridVertex;
	#to: GridVertex;
	#grid: CartesianGridGraph;

	constructor(from: GridVertex, to: GridVertex, grid: CartesianGridGraph) {
		this.#from = from;
		this.#to = to;
		this.#grid = grid;
	}

	public get from(): GridVertex {
		return this.#from;
	}

	public get to(): GridVertex {
		return this.#to;
	}

	public get type(): 'directedEdge' {
		return 'directedEdge';
	}

	public get vertices(): [GridVertex, GridVertex] {
		return [this.#from, this.#to];
	}

	public get center(): Point {
		return Point.center(this.#from.center, this.#to.center);
	}

	public toString(): string {
		return `(${this.#from}->${this.#to})`;
	}

	public *neighbors(): Iterable<GridDirectedEdge> {
		yield* this.predecessors();
		yield* this.successors();
	}

	public *successors(): Iterable<GridDirectedEdge> {
		for (const neighbor of this.#to.neighbors()) {
			yield this.#grid.getDirectedEdge(this.#to, neighbor);
		}
	}

	public *predecessors(): Iterable<GridDirectedEdge> {
		for (const neighbor of this.#from.neighbors()) {
			yield this.#grid.getDirectedEdge(neighbor, this.#from);
		}
	}

	public translate(vector: Vector): GridDirectedEdge {
		const newStart = this.#from.translate(vector);
		const newEnd = this.#to.translate(vector);
		return this.#grid.getDirectedEdge(newStart, newEnd);
	}

	public invert(): GridDirectedEdge {
		return this.#grid.getDirectedEdge(this.#to, this.#from);
	}

	public toUndirected(): GridEdge {
		return this.#grid.getEdge(this.#from, this.#to);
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
