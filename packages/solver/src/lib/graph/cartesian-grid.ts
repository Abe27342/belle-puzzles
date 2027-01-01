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

	/** Resolve square lattice coordinates to the same shape as `polyomino(faces)`. */
	public polyominoAt(coordinates: readonly PointLike[]) {
		return this.polyomino(coordinates.map((coord) => this.getFace(coord)));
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

/** The five free tetrominoes, expressed in whole square steps. */
export function squareTetrominoes(grid: CartesianGridGraph) {
	return {
		O: grid.polyominoAt([
			[0, 0],
			[1, 0],
			[0, 1],
			[1, 1],
		]),
		L: grid.polyominoAt([
			[0, 0],
			[0, 1],
			[0, 2],
			[1, 2],
		]),
		T: grid.polyominoAt([
			[0, 0],
			[1, 0],
			[2, 0],
			[1, 1],
		]),
		I: grid.polyominoAt([
			[0, 0],
			[1, 0],
			[2, 0],
			[3, 0],
		]),
		S: grid.polyominoAt([
			[0, 0],
			[1, 0],
			[1, 1],
			[2, 1],
		]),
	};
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
