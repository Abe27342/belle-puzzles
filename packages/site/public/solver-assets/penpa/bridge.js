// Globals expected by the pinned classic Penpa drawing scripts. The editor,
// its settings/storage, interactive UI, and analytics are never initialized.
const UserSettings = {
	displaysize: 36, // Our diagram scale, in pixels per cell.
	show_solution: true, // Draw the answer layer even in question mode.
};
const PenpaUI = { set_visible_modes_by_gridtype() {} };
// Penpa uses a global "pu" representing the puzzle.
let pu;

window.renderScene = async function ({ width, height, marks }) {
	// Match the editor's size limit for square grids (general.js).
	if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 100))
		throw new Error('Penpa supports square grids up to 100 × 100.');
	pu = new Puzzle_square(width, height, UserSettings.displaysize);
	pu.resol = 1; // (resolution): One PNG pixel per canvas unit
	pu.reset_frame();
	const cell = ({ x, y }) => {
		if (
			!Number.isInteger(x) ||
			!Number.isInteger(y) ||
			x < 0 ||
			y < 0 ||
			x >= width ||
			y >= height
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
		switch (mark.kind) {
			case 'shade':
				layer.surface[i] = 4; // Penpa surface style: solid black.
				break;
			case 'number':
				layer.number[i] = [
					String(mark.value),
					shades.has(i) ? 4 : 1, // font style: 4 = white, 1 = black
					'1', // number mode: '1' = normal
				];
				break;
			case 'triangle':
				layer.symbol[i] = [
					{ NW: 1, SW: 2, SE: 3, NE: 4 }[mark.corner],
					'tri', // means "rotate triangles counterclockwise from NW"
					1, // drawing pass
				];
				break;
			case 'border': {
				const [, ne, se, sw] = pu.point[i].surround;
				// Edge style 2 is a solid, 3-pixel black line, thicker than the grid.
				layer.lineE[mark.side === 'right' ? [ne, se] : [sw, se]] = 2;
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
					? resolve(blob)
					: reject(new Error('PNG encoding failed.')),
			'image/png'
		)
	);
};
