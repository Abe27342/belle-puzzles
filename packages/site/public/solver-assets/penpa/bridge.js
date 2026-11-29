// Globals expected by the pinned classic Penpa drawing scripts. The editor,
// its settings/storage, interactive UI, and analytics are never initialized.
const UserSettings = { displaysize: 36 }; // Our diagram scale, in pixels per cell.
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
	// Penpa separates marks built in to the puzzle and those added as deductions into two layers,
	// question (q) and answer (a). This doesn't matter a ton for our purposes (only rendering solution,
	// no interaction), but we still respect the layer distinction.
	const layerKeys = ['pu_q', 'pu_a'];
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

	// This uses similar rendering strategy to Penpa, omitting editor overlays (cursor, selection).
	pu.ctx.fillStyle = '#fff';
	pu.ctx.fillRect(0, 0, pu.canvasx, pu.canvasy);
	for (const layer of layerKeys) pu.draw_surface(layer);
	// Pass 1 matches the triangle tuple above: draw it beneath the grid frame.
	for (const layer of layerKeys) pu.draw_symbol(layer, 1);
	pu.draw_frame();
	for (const layer of layerKeys) pu.draw_line(layer);
	for (const layer of layerKeys) pu.draw_number(layer);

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
