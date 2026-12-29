// Penpa docs/js/style.js: set_surface_style and set_font_style.
export const SurfaceStyle = {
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
} as const;
export const NumberStyle = {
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
} as const;

// Penpa stores number modes as strings. Corner, Side and KillerSum use its numberS table.
export const NumberMode = {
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
} as const;

// Penpa docs/js/class_square.js: draw_tri includes whole squares as well as triangles.
export const TriangleSymbol = {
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
} as const;
export const SymbolPass = { BelowGrid: 1, AboveGrid: 2 };
export const KakuroSymbol = { BlackWithDiagonal: 1 };
// Penpa docs/js/class_square.js: circle symbols and draw_firefly.
export const CircleSymbol = {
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
} as const;
export const FireflySymbol = { E: 1, S: 2, W: 3, N: 4, NoDot: 5 };
// NumberMode.Arrow suffixes in Penpa's draw_number.
export const ArrowDirection = { N: 0, W: 1, E: 2, S: 3 };
export const vertexStep = {
	right: [1, 0],
	down: [0, 1],
	'down-right': [1, 1],
	'down-left': [-1, 1],
} as const;

// Penpa docs/js/style.js: set_line_style is shared by edges, grids, cages and cursors.
export const EdgeStyle = {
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
} as const;
