export type PointLike = Point | readonly [x: number, y: number];

export class Point extends Array<number> implements Iterable<number> {
	public constructor(x: number, y: number) {
		super(2);
		this[0] = x;
		this[1] = y;
		Object.setPrototypeOf(this, Point.prototype);
	}

	public get x(): number {
		return this[0];
	}

	public get y(): number {
		return this[1];
	}

	public static from(value: PointLike): Point {
		return value instanceof Point ? value : new Point(value[0], value[1]);
	}

	public add(vector: VectorLike): Point {
		const value = Vector.from(vector);
		return new Point(this.x + value.dx, this.y + value.dy);
	}

	public subtract(other: PointLike): Vector {
		const point = Point.from(other);
		return new Vector(this.x - point.x, this.y - point.y);
	}

	public reflectAcross(center: PointLike): Point {
		const point = Point.from(center);
		return point.add(point.subtract(this));
	}

	public equals(other: PointLike): boolean {
		const point = Point.from(other);
		return this.x === point.x && this.y === point.y;
	}

	public static center(...points: PointLike[]): Point {
		const n = points.length;
		if (n === 0) {
			throw new Error('Cannot compute center of zero points');
		}
		let sumX = 0;
		let sumY = 0;
		for (const p of points) {
			const point = Point.from(p);
			sumX += point.x;
			sumY += point.y;
		}
		return new Point(sumX / n, sumY / n);
	}

	public static readonly origin = new Point(0, 0);

	public toString(): string {
		return `${this.x},${this.y}`;
	}

	/**
	 * Rotates this point 90 degrees counterclockwise about `other`.
	 * @remarks
	 * The odd API shape is because I don't want to get into any oddities with floating point math, since
	 * we're using points to index into structures.
	 */
	public rotate90About(other: Point): Point {
		const v = this.subtract(other);
		// Grid y increases downward.
		const vRotated = new Vector(v.dy, -v.dx);
		return other.add(vRotated);
	}

	/**
	 * Standard comparator using lexicographical order, prioritizing y
	 * (i.e. reading order, interpreting the point as part of a 2d grid with y going downward)
	 */
	public compare(other: Point) {
		if (this.y !== other.y) {
			return this.y - other.y;
		}

		return this.x - other.x;
	}
}

export type VectorLike = Vector | readonly [dx: number, dy: number];

export class Vector extends Array<number> implements Iterable<number> {
	public constructor(dx: number, dy: number) {
		super(2);
		this[0] = dx;
		this[1] = dy;
		Object.setPrototypeOf(this, Vector.prototype);
	}

	public get dx(): number {
		return this[0];
	}

	public get dy(): number {
		return this[1];
	}

	public static from(value: VectorLike): Vector {
		return value instanceof Vector ? value : new Vector(value[0], value[1]);
	}

	public static readonly zero = new Vector(0, 0);

	public add(other: VectorLike): Vector {
		const vector = Vector.from(other);
		return new Vector(this.dx + vector.dx, this.dy + vector.dy);
	}

	public subtract(other: VectorLike): Vector {
		const vector = Vector.from(other);
		return new Vector(this.dx - vector.dx, this.dy - vector.dy);
	}

	public dot(other: VectorLike): number {
		const vector = Vector.from(other);
		return this.dx * vector.dx + this.dy * vector.dy;
	}

	/** In y-down coordinates, positive when `other` lies to the right of `this`. */
	public cross(other: VectorLike): number {
		const vector = Vector.from(other);
		return this.dx * vector.dy - this.dy * vector.dx;
	}

	public negate(): Vector {
		return new Vector(-this.dx, -this.dy);
	}

	public scale(factor: number): Vector {
		return new Vector(this.dx * factor, this.dy * factor);
	}

	public equals(other: VectorLike): boolean {
		const vector = Vector.from(other);
		return this.dx === vector.dx && this.dy === vector.dy;
	}

	public toString(): string {
		return `[${this.dx}, ${this.dy}]`;
	}
}
