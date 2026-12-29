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

// Penpa docs/js/style.js: set_surface_style and set_font_style.
const SurfaceStyle = {
	Transparent: 0,
	VeryDarkGray: 1,
	VeryLightGreen: 2,
	LightGray: 3,
	SolidBlack: 4,
	VeryLightBlue: 5,
	LightRed: 6,
	Yellow: 7,
	Gray: 8,
	LightPink: 9,
	LightOrange: 10,
	LightPurple: 11,
	LightBrown: 12,
	TranslucentOrange: 13,
	VeryLightGray: 99,
	Conflict: 100,
};
const NumberStyle = {
	Outline: 0,
	Black: 1,
	LightGreen: 2,
	Gray: 3,
	White: 4,
	WhiteBackground: 5,
	WhiteCircle: 6,
	BlackCircle: 7,
	LightBlue: 8,
	Blue: 9,
	Red: 10,
	RedCircle: 11,
};

// Penpa stores number modes as strings. Corner, Side and KillerSum use its numberS table.
const NumberMode = {
	Normal: '1',
	Arrow: '2',
	Corner: '3',
	Tapa: '4',
	Small: '5',
	Medium: '6',
	Candidates: '7',
	Long: '8',
	Side: '9',
	Large: '10',
	KillerSum: '11',
};

// Penpa docs/js/class_square.js: draw_tri includes whole squares as well as triangles.
const TriangleSymbol = {
	GraySquare: 0,
	NW: 1,
	SW: 2,
	SE: 3,
	NE: 4,
	SolidSquare: 5,
	GraySW: 6,
	GraySE: 7,
	GrayNE: 8,
	GrayNW: 9,
};
const SymbolPass = { BelowGrid: 1, AboveGrid: 2 };
const KakuroSymbol = { BlackWithDiagonal: 1 };
// Penpa docs/js/class_square.js: circle symbols and draw_firefly.
const CircleSymbol = {
	DoubleRing: 0,
	White: 1,
	Black: 2,
	LightGray: 3,
	DashedOutline: 4,
	GrayOutlined: 5,
	GrayRing: 6,
	WhiteDisk: 7,
	BoldWhite: 8,
	BoldGray: 9,
	ColoredRing: 10,
	Red: 11,
	Green: 12,
	Outline: 13,
};
const FireflySymbol = { E: 1, S: 2, W: 3, N: 4, NoDot: 5 };
// NumberMode.Arrow suffixes in Penpa's draw_number.
const ArrowDirection = { N: 0, W: 1, E: 2, S: 3 };
const vertexStep = {
	right: [1, 0],
	down: [0, 1],
	'down-right': [1, 1],
	'down-left': [-1, 1],
};

// Penpa docs/js/style.js: set_line_style is shared by edges, grids, cages and cursors.
const EdgeStyle = {
	Invisible: 0,
	Grid: 1,
	Thick: 2,
	Green: 3,
	Black: 4,
	Gray: 5,
	WideGray: 6,
	GrayCage: 7,
	Red: 8,
	LightBlue: 9,
	DashedBlackCage: 10,
	DashedGrid: 11,
	DashedVeryDarkGray: 12,
	BoldDashed: 13,
	DashedDarkGray: 14,
	DashedGrayCage: 15,
	BlackCage: 16,
	BoldDashedWall: 17,
	White: 20,
	ExtraThick: 21,
	Double: 30,
	Short: 40,
	GridLike: 80,
	Cross: 98,
	Cursor: 99,
	PanelCursor: 100,
	SudokuCursor: 101,
	GrayCageVariant: 107,
	ShortDashedBlackCage: 110,
	ShortDashedGrayCage: 115,
	BlackCageVariant: 116,
};

/**
 * Translates a {@import('@belle-puzzles/solver').PuzzleScene} into a Penpa diagram and renders it as a PNG.
 * @param {import('@belle-puzzles/solver').PuzzleScene} scene Width and height in cells;
 * marks use doubled-grid coordinates with the top-left vertex at (0, 0).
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
	) {
		throw new Error('Penpa supports square grids up to 100 × 100.');
	}
	pu = new Puzzle_square(faceWidth, faceHeight, UserSettings.displaysize);
	pu.canvasxy_update();
	// Target at least one bitmap pixel per CSS pixel; cap the longer bitmap edge at 4096 pixels.
	pu.resol = Math.min(
		Math.max(1, pixelRatio),
		4096 / Math.max(pu.canvasx, pu.canvasy)
	);
	pu.reset_frame();
	function validatePoint(x, y, width, height) {
		if (
			!Number.isInteger(x) ||
			!Number.isInteger(y) ||
			x < 0 ||
			y < 0 ||
			x >= width ||
			y >= height
		) {
			throw new Error('Mark outside Penpa grid.');
		}
	}
	function penpaPoint(x, y) {
		validatePoint(x, y, 2 * faceWidth + 1, 2 * faceHeight + 1);
		// Anchor at the cell to the right/below when on a grid line.
		const cell = Math.floor(x / 2) + 2 + (Math.floor(y / 2) + 2) * pu.nx0;
		const onColumnLine = x % 2 === 0;
		const onRowLine = y % 2 === 0;
		if (onColumnLine && onRowLine) {
			return pu.point[cell].surround[0];
		} // NW vertex
		if (onColumnLine) {
			return pu.point[cell].neighbor[2];
		} // left edge
		if (onRowLine) {
			// Penpa sorts the bottom padding row's neighbors in place. Use
			// the last playable row's bottom edge instead of the padding's top.
			if (y === 2 * faceHeight) {
				return pu.point[cell - pu.nx0].neighbor[1];
			}
			return pu.point[cell].neighbor[0];
		} // top edge
		return cell;
	}
	const shades = new Set(
		marks
			.filter((mark) => mark.kind === 'shade')
			.map(({ x, y }) => penpaPoint(x, y))
	);
	const coloredNumbers = [];
	for (const mark of marks) {
		// Penpa separates puzzle givens (question/pu_q) and deductions (answer/pu_a) into different layers.
		const answer = mark.layer === 'answer';
		const layer = answer ? pu.pu_a : pu.pu_q;
		const { x, y } = mark;
		const i = penpaPoint(x, y);
		switch (mark.kind) {
			case 'shade':
				layer.surface[i] = SurfaceStyle.SolidBlack;
				if (mark.color) {
					(answer ? pu.pu_a_col : pu.pu_q_col).surface[i] =
						mark.color;
				} else if (answer) {
					pu.pu_a_col.surface[i] = Color.BLUE_LIGHT;
				}
				break;
			case 'number':
				if (mark.color) {
					coloredNumbers.push({ point: pu.point[i], mark });
					break;
				}
			case 'label':
			case 'arrow':
				layer.number[i] = [
					mark.kind === 'arrow'
						? `${mark.value ?? ''}_${
								ArrowDirection[mark.direction]
						  }`
						: String(mark.value),
					shades.has(i)
						? NumberStyle.White
						: answer
						? NumberStyle.LightBlue
						: NumberStyle.Black,
					mark.kind === 'arrow'
						? NumberMode.Arrow
						: NumberMode.Normal,
				];
				break;
			case 'vertex-number':
				layer.number[i] = [
					String(mark.value),
					NumberStyle.WhiteCircle,
					NumberMode.Normal,
				];
				break;
			case 'corner-number': {
				const nw = pu.corner_table[i][pu.point[i].surround[0]];
				layer.numberS[nw] = [
					String(mark.value),
					shades.has(i) ? NumberStyle.White : NumberStyle.Black,
				];
				break;
			}
			case 'kakuro-clue': {
				layer.symbol[i] = [
					KakuroSymbol.BlackWithDiagonal,
					'kakuro',
					SymbolPass.AboveGrid,
				];
				const [, ne, , sw] = pu.point[i].surround;
				if (mark.down !== undefined) {
					layer.numberS[pu.corner_table[i][sw]] = [
						String(mark.down),
						NumberStyle.White,
					];
				}
				if (mark.across !== undefined) {
					layer.numberS[pu.corner_table[i][ne]] = [
						String(mark.across),
						NumberStyle.White,
					];
				}
				break;
			}
			case 'circle':
				layer.symbol[i] = mark.direction
					? [
							FireflySymbol[mark.direction],
							'firefly',
							SymbolPass.AboveGrid,
					  ]
					: [
							mark.fill === 'black'
								? CircleSymbol.Black
								: CircleSymbol.White,
							'circle_M',
							SymbolPass.AboveGrid,
					  ];
				if (mark.value !== undefined) {
					layer.number[i] = [
						String(mark.value),
						mark.fill === 'black'
							? NumberStyle.White
							: NumberStyle.Black,
						NumberMode.Normal,
					];
				}
				break;
			case 'dot':
				layer.symbol[i] = [
					CircleSymbol.White,
					'circle_S',
					SymbolPass.AboveGrid,
				];
				break;
			case 'bar': {
				const [dx, dy] = mark.vertical ? [0, 1] : [1, 0];
				const start = penpaPoint(x - dx, y - dy);
				const end = penpaPoint(x + dx, y + dy);
				const key = `${start},${end}`;
				layer.line[key] = EdgeStyle.Thick;
				if (answer) {
					pu.pu_a_col.line[key] = Color.BLUE_LIGHT;
				}
				break;
			}
			case 'path': {
				const next =
					mark.side === 'right'
						? penpaPoint(x + 2, y)
						: penpaPoint(x, y + 2);
				const key = `${i},${next}`;
				layer.line[key] = mark.double
					? EdgeStyle.Double
					: EdgeStyle.Thick;
				if (answer) {
					pu.pu_a_col.line[key] = Color.BLUE_LIGHT;
				}
				break;
			}
			case 'vertex-line': {
				const [dx, dy] = vertexStep[mark.direction];
				const key = `${i},${penpaPoint(x + 2 * dx, y + 2 * dy)}`;
				layer.lineE[key] = EdgeStyle.Thick;
				if (answer) {
					pu.pu_a_col.lineE[key] = Color.BLUE_LIGHT;
				}
				break;
			}
			case 'triangle':
				if (answer) {
					pu.pu_a_col.symbol[i] = Color.BLUE_LIGHT;
				}
				layer.symbol[i] = [
					TriangleSymbol[mark.corner],
					'tri',
					SymbolPass.BelowGrid,
				];
				break;
			case 'border': {
				const [, ne, se, sw] = pu.point[i].surround;
				const edge = (mark.side === 'right' ? [ne, se] : [sw, se]).join(
					','
				);
				layer.lineE[edge] = EdgeStyle.Thick;
				if (answer) {
					pu.pu_a_col.lineE[edge] = Color.BLUE_LIGHT;
				}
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
	// Penpa's normal-number mode doesn't forward custom ink to its font helper.
	for (const { point, mark } of coloredNumbers) {
		set_font_style(pu.ctx, 0.7 * pu.size, NumberStyle.Black, mark.color);
		pu.ctx.text(
			String(mark.value),
			point.x,
			point.y + 0.06 * pu.size,
			0.8 * pu.size
		);
	}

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
