/*
 * The subset of Penpa's drawing API used by the read-only host.
 *
 * Solver and Penpa coordinates on the same boards:
 * [Squares](./square-coordinates.svg) | [Hexagons](./hexagonal-coordinates.svg) | [Triangles](./triangular-coordinates.svg)
 *
 * Penpa gives cell centers, vertices and edge midpoints IDs in a single
 * `puzzle.point` array. An ID is an array index, not a position on the canvas:
 * moving the drawing changes each point's `x` and `y` but leaves its ID and
 * connections intact. `centerlist` selects the centers of the playable cells
 * from this larger array, which also contains points outside the board.
 *
 * In `create_point()` each pair of nested row and column loops appends an array of
 * points. We call one such array a *block* and its row length the *stride*.
 * With stride `s` and `r` rows, the ID at column `i`, row `j` in block `b` is
 *
 *     id = b * s * r + j * s + i
 *
 * Squares use `nx0` columns and `ny0` rows (the cell bounds plus two slots
 * of padding on each side), with centers in block 0. Hexagons and triangles
 * use square blocks with the same arrangement of points but exchange the roles
 * of centers and vertices: each hexagon center is a triangular grid vertex.
 *
 *     Block     Hexagonal grid          Triangular grid
 *       0       cell centers            vertices
 *       1       vertices                upward triangle centers
 *       2       vertices                downward triangle centers
 *       3-5     edge midpoints          edge midpoints (one block per direction)
 *
 * A block number is not Penpa's point `type`: both triangle center blocks
 * have type 0. For a center, `adjacent` lists centers across its edges,
 * `neighbor` lists edge midpoints, and `surround` lists vertices in perimeter
 * order. Two adjacent cells therefore share exactly two `surround` IDs.
 * Those endpoints identify their border in a drawing layer's `lineE` table.
 */

/** A drawing position and its connections to other Penpa point IDs. */
export interface Point {
	x: number;
	y: number;
	adjacent: number[];
	neighbor: number[];
	surround: number[];
}

export interface Layer {
	surface: Record<number, number>;
	symbol: Record<number, [number, string, number]>;
	number: Record<number, [string, number, string]>;
	numberS: Record<number, [string, number]>;
	line: Record<string, number>;
	lineE: Record<string, number>;
}

type Colors = {
	[K in 'surface' | 'symbol' | 'line' | 'lineE']: Record<string, string>;
};

export interface Puzzle {
	point: Point[];
	centerlist: number[];
	make_frameline(): void;
	pu_q: Layer;
	pu_a: Layer;
	pu_q_col: Colors;
	pu_a_col: Colors;
	canvas: HTMLCanvasElement;
	ctx: CanvasRenderingContext2D & {
		text(value: string, x: number, y: number, width: number): void;
	};
	canvasx: number;
	canvasy: number;
	size: number;
	resol: number;
	flushcanvas(reset: boolean): void;
	draw(): void;
}

export interface SquarePuzzle extends Puzzle {
	nx0: number;
	ny0: number;
	corner_table: Record<number, Record<number, number>>;
	canvasxy_update(): void;
	reset_frame(): void;
}

export interface CellPuzzle extends Puzzle {
	create_point(): void;
	point_move(dx: number, dy: number, angle: number): void;
	canvas_size_setting(): void;
}

type Constructor<T> = new (width: number, height: number, size: number) => T;

declare global {
	interface Window {
		Penpa: {
			Puzzle_square: Constructor<SquarePuzzle>;
			Puzzle_hex: Constructor<CellPuzzle>;
			Puzzle_tri: Constructor<CellPuzzle & { n0: number }>;
			Color: { BLUE_LIGHT: string };
			displaySize: number;
			setPuzzle(puzzle: Puzzle): void;
			set_font_style(
				ctx: CanvasRenderingContext2D,
				size: number,
				style: number,
				color: string
			): void;
		};
	}
}

export function setResolution(puzzle: Puzzle, pixelRatio: number) {
	// Keep at least one pixel per CSS pixel unless the bitmap exceeds 4096px.
	puzzle.resol = Math.min(
		Math.max(1, pixelRatio),
		4096 / Math.max(puzzle.canvasx, puzzle.canvasy)
	);
}
