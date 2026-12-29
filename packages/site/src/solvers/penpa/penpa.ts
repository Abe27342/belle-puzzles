// Only the parts of Penpa's drawing API used by the read-only host.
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
	corner_table: Record<number, Record<number, number>>;
	canvasxy_update(): void;
	reset_frame(): void;
}

export interface CellPuzzle extends Puzzle {
	centerlist: number[];
	create_point(): void;
	point_move(dx: number, dy: number, angle: number): void;
	make_frameline(): void;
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
