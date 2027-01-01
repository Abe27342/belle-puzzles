import type { CartesianScene } from '@belle-puzzles/solver';
import { setResolution } from './penpa';

/** [Doubled solver coordinates and Penpa point IDs](./square-coordinates.svg) */
export function prepareCartesianBoard(
	scene: CartesianScene,
	pixelRatio: number
) {
	const { faceWidth, faceHeight } = scene;
	// Match the editor's size limit (general.js).
	if (
		![faceWidth, faceHeight].every(
			(n) => Number.isInteger(n) && n > 0 && n <= 100
		)
	) {
		throw new Error('Penpa supports square grids up to 100 × 100.');
	}
	const puzzle = new window.Penpa.Puzzle_square(
		faceWidth,
		faceHeight,
		window.Penpa.displaySize
	);
	window.Penpa.setPuzzle(puzzle);
	puzzle.canvasxy_update();
	setResolution(puzzle, pixelRatio);
	puzzle.reset_frame();

	function point(x: number, y: number) {
		if (
			!Number.isInteger(x) ||
			!Number.isInteger(y) ||
			x < 0 ||
			y < 0 ||
			x > 2 * faceWidth ||
			y > 2 * faceHeight
		) {
			throw new Error('Mark outside Penpa grid.');
		}
		// Anchor at the cell to the right/below when on a grid line.
		const cell =
			Math.floor(x / 2) + 2 + (Math.floor(y / 2) + 2) * puzzle.nx0;
		const onColumnLine = x % 2 === 0;
		const onRowLine = y % 2 === 0;
		if (onColumnLine && onRowLine) {
			return puzzle.point[cell].surround[0];
		} // NW vertex
		if (onColumnLine) {
			return puzzle.point[cell].neighbor[2];
		} // left edge
		if (onRowLine) {
			// Penpa sorts the bottom padding row's neighbors in place. Use
			// the last playable row's bottom edge instead of the padding's top.
			if (y === 2 * faceHeight) {
				return puzzle.point[cell - puzzle.nx0].neighbor[1];
			}
			return puzzle.point[cell].neighbor[0];
		} // top edge
		return cell;
	}
	return { type: scene.type, puzzle, marks: scene.marks, point };
}
