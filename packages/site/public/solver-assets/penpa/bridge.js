// Globals expected by the pinned classic Penpa drawing scripts. The editor,
// its settings/storage, interactive UI, and analytics are never initialized.
const UserSettings = { displaysize: 36 };
const PenpaUI = { set_visible_modes_by_gridtype() {} };
let pu;

window.renderScene = async function ({ width, height, marks }) {
	if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 100))
		throw new Error('Penpa supports square grids up to 100 × 100.');
	pu = new Puzzle_square(width, height, UserSettings.displaysize);
	pu.resol = 1;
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
				layer.surface[i] = 4;
				break;
			case 'number':
				layer.number[i] = [
					String(mark.value),
					shades.has(i) ? 4 : 1,
					'1',
				];
				break;
			case 'triangle':
				// Penpa's "tri" rotates counterclockwise from NW, codes 1–4.
				layer.symbol[i] = [
					{ NW: 1, SW: 2, SE: 3, NE: 4 }[mark.corner],
					'tri',
					1,
				];
				break;
			case 'border': {
				const [, ne, se, sw] = pu.point[i].surround;
				layer.lineE[mark.side === 'right' ? [ne, se] : [sw, se]] = 2;
				break;
			}
			default:
				throw new Error('Unsupported Penpa mark.');
		}
	}

	// Use Penpa's own passes, omitting editor overlays (cursor, selection).
	pu.ctx.fillStyle = '#fff';
	pu.ctx.fillRect(0, 0, pu.canvasx, pu.canvasy);
	for (const layer of ['pu_q', 'pu_a']) pu.draw_surface(layer);
	for (const layer of ['pu_q', 'pu_a']) pu.draw_symbol(layer, 1);
	pu.draw_frame();
	for (const layer of ['pu_q', 'pu_a']) pu.draw_line(layer);
	for (const layer of ['pu_q', 'pu_a']) pu.draw_number(layer);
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
