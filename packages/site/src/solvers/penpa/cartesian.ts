import type { CartesianScene } from '@belle-puzzles/solver';
import { shadeEnclosedHoles } from './cells';
import { setResolution, type SquarePuzzle } from './penpa';

function computeDisplayBounds(cells: CartesianScene['cells']) {
	let left = Infinity,
		right = -Infinity,
		top = Infinity,
		bottom = -Infinity;
	for (const { x, y, representative } of cells) {
		if (
			!Number.isInteger(x) ||
			!Number.isInteger(y) ||
			representative !== undefined
		) {
			throw new Error('Invalid square address.');
		}
		left = Math.min(left, x);
		right = Math.max(right, x);
		top = Math.min(top, y);
		bottom = Math.max(bottom, y);
	}
	const width = right - left + 1;
	const height = bottom - top + 1;
	// Match the editor's size limit (general.js).
	if (
		![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 100)
	) {
		throw new Error('Penpa supports square grids up to 100 × 100.');
	}
	return { left, top, width, height };
}

type DisplayBounds = ReturnType<typeof computeDisplayBounds>;

function translateMarkToDisplay(
	{ left, top, width, height }: DisplayBounds,
	markX: number,
	markY: number
) {
	// Bounds count whole cells, but marks use doubled coordinates.
	const x = markX - 2 * left;
	const y = markY - 2 * top;
	if (
		!Number.isInteger(markX) ||
		!Number.isInteger(markY) ||
		x < 0 ||
		y < 0 ||
		x > 2 * width ||
		y > 2 * height
	) {
		throw new Error('Mark outside Penpa grid.');
	}
	return { x, y };
}

/** [Doubled solver coordinates and Penpa point IDs](./square-coordinates.svg) */
function penpaPointId(
	puzzle: SquarePuzzle,
	{ width, height }: DisplayBounds,
	x: number,
	y: number
) {
	// Anchor at the cell to the right/below when on a grid line.
	const cell = Math.floor(x / 2) + 2 + (Math.floor(y / 2) + 2) * puzzle.nx0;
	const onColumnLine = x % 2 === 0;
	const onRowLine = y % 2 === 0;
	if (onColumnLine && onRowLine) {
		return puzzle.point[cell].surround[0];
	} // NW vertex
	if (onColumnLine) {
		if (x === 2 * width) {
			return puzzle.point[cell - 1].neighbor[3];
		}
		return puzzle.point[cell].neighbor[2];
	} // left edge
	if (onRowLine) {
		// Penpa sorts the bottom padding row's neighbors in place. Use
		// the last playable row's bottom edge instead of the padding's top.
		if (y === 2 * height) {
			return puzzle.point[cell - puzzle.nx0].neighbor[1];
		}
		return puzzle.point[cell].neighbor[0];
	} // top edge
	return cell;
}

export function prepareCartesianBoard(
	scene: CartesianScene,
	pixelRatio: number
) {
	const bounds = computeDisplayBounds(scene.cells);
	const puzzle = new window.Penpa.Puzzle_square(
		bounds.width,
		bounds.height,
		window.Penpa.displaySize
	);
	window.Penpa.setPuzzle(puzzle);
	puzzle.canvasxy_update();
	setResolution(puzzle, pixelRatio);
	puzzle.reset_frame();

	function point(markX: number, markY: number) {
		const { x, y } = translateMarkToDisplay(bounds, markX, markY);
		return penpaPointId(puzzle, bounds, x, y);
	}
	// reset_frame initializes the entire bounding rectangle.
	const centers = new Set(
		scene.cells.map(({ x, y }) => point(2 * x + 1, 2 * y + 1))
	);
	if (centers.size !== puzzle.centerlist.length) {
		puzzle.centerlist = puzzle.centerlist.filter((id) => centers.has(id));
		shadeEnclosedHoles(puzzle, puzzle.nx0, puzzle.ny0, [0]);
		puzzle.make_frameline();
	}
	return { type: scene.type, puzzle, marks: scene.marks, point };
}
