// Globals expected by the pinned classic Penpa drawing scripts. The editor,
// its settings/storage, interactive UI, and analytics are never initialized.
const UserSettings = {
	displaysize: 36, // Cell side length in CSS pixels.
	show_solution: true, // Draw the answer layer even in question mode.
	custom_colors_on: true,
};
const PenpaUI = { set_visible_modes_by_gridtype() {} };
// Penpa uses a global "pu" representing the puzzle.
let pu;

/**
 * Translates a {@import('@belle-puzzles/solver').PuzzleScene} into a Penpa diagram and renders it as a PNG.
 * @param {import('@belle-puzzles/solver').PuzzleScene} scene Width and height in cells;
 * marks use zero-based column (x) and row (y) coordinates.
 * @param {number} pixelRatio Device pixels per CSS pixel in the displaying window.
 * @returns The PNG and its intended display width and height in CSS pixels.
 */
window.renderScene = async function (
	{ faceWidth, faceHeight, marks },
	pixelRatio
) {
	// Match the editor's size limit for square grids (general.js).
	if (
		![faceWidth, faceHeight].every(
			(n) => Number.isInteger(n) && n > 0 && n <= 100
		)
	)
		throw new Error('Penpa supports square grids up to 100 × 100.');
	pu = new Puzzle_square(faceWidth, faceHeight, UserSettings.displaysize);
	pu.canvasxy_update();
	// Target at least one bitmap pixel per CSS pixel; cap the longer bitmap edge at 4096 pixels.
	pu.resol = Math.min(
		Math.max(1, pixelRatio),
		4096 / Math.max(pu.canvasx, pu.canvasy)
	);
	pu.reset_frame();
	const cell = ({ x, y }) => {
		if (
			!Number.isInteger(x) ||
			!Number.isInteger(y) ||
			x < 0 ||
			y < 0 ||
			x >= faceWidth ||
			y >= faceHeight
		)
			throw new Error('Mark outside Penpa grid.');
		// Penpa indexes cell centers row by row, with two padding cells on every side.
		return x + 2 + (y + 2) * pu.nx0;
	};
	const shades = new Set(
		marks.filter((mark) => mark.kind === 'shade').map(cell)
	);
	for (const mark of marks) {
		const i = cell(mark);
		// Penpa separates puzzle givens (question/pu_q) and deductions (answer/pu_a) into different layers.
		const layer = mark.layer === 'given' ? pu.pu_q : pu.pu_a;
		// Match Penpa's blue number style (8) for other kinds of answer marks.
		const answer = mark.layer === 'answer';
		switch (mark.kind) {
			case 'shade':
				layer.surface[i] = 4; // Penpa surface style: solid black.
				if (answer) pu.pu_a_col.surface[i] = Color.BLUE_LIGHT;
				break;
			case 'number':
				layer.number[i] = [
					String(mark.value),
					shades.has(i) ? 4 : answer ? 8 : 1, // White on a shade; otherwise blue answers, black givens.
					'1', // number mode: '1' = normal
				];
				break;
			case 'triangle':
				if (answer) pu.pu_a_col.symbol[i] = Color.BLUE_LIGHT;
				layer.symbol[i] = [
					{ NW: 1, SW: 2, SE: 3, NE: 4 }[mark.corner],
					'tri', // means "rotate triangles counterclockwise from NW"
					1, // drawing pass
				];
				break;
			case 'border': {
				const [, ne, se, sw] = pu.point[i].surround;
				// Edge style 2 is a solid, 3-pixel black line, thicker than the grid.
				const edge = (mark.side === 'right' ? [ne, se] : [sw, se]).join(',');
				layer.lineE[edge] = 2;
				if (answer) pu.pu_a_col.lineE[edge] = Color.BLUE_LIGHT;
				break;
			}
			default:
				throw new Error('Unsupported Penpa mark.');
		}
	}

	// A fresh board in surface mode has no editor overlays. Draw the board
	// directly: redraw() also updates the editor's tool panel and undo buttons.
	pu.flushcanvas(false);
	pu.draw();

	return new Promise((resolve, reject) =>
		pu.canvas.toBlob(
			(blob) =>
				blob
					? resolve({
							png: blob,
							width: pu.canvasx,
							height: pu.canvasy,
					  })
					: reject(new Error('PNG encoding failed.')),
			'image/png'
		)
	);
};
