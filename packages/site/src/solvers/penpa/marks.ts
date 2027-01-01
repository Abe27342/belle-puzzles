import type { PuzzleScene, SceneMark } from '@belle-puzzles/solver';
import type { prepareCartesianBoard } from './cartesian';
import type { prepareCellBoard } from './cells';
import {
	ArrowDirection,
	CircleSymbol,
	EdgeStyle,
	FireflySymbol,
	KakuroSymbol,
	NumberMode,
	NumberStyle,
	SurfaceStyle,
	SymbolPass,
	TriangleSymbol,
	vertexStep,
} from './constants';
import type { Point, Puzzle, SquarePuzzle } from './penpa';

type CartesianBoard = ReturnType<typeof prepareCartesianBoard>;
type CellBoard = ReturnType<typeof prepareCellBoard>;
type Mark = PuzzleScene['marks'][number];
type OfKind<K extends Mark['kind']> = Extract<Mark, { kind: K }>;
export interface ColoredNumber {
	point: Point;
	value: number;
	color: string;
}

function markTarget(puzzle: Puzzle, mark: Mark, id: number, shaded: boolean) {
	const answer = mark.layer === 'answer';
	const layer = answer ? puzzle.pu_a : puzzle.pu_q;
	const colors = answer ? puzzle.pu_a_col : puzzle.pu_q_col;
	function line(
		table: 'line' | 'lineE',
		start: number,
		end: number,
		style: number = EdgeStyle.Thick
	) {
		const key = `${start},${end}`;
		layer[table][key] = style;
		if (answer) {
			colors[table][key] = window.Penpa.Color.BLUE_LIGHT;
		}
	}
	const ink = shaded
		? NumberStyle.White
		: answer
		? NumberStyle.LightBlue
		: NumberStyle.Black;
	return { id, layer, colors, answer, line, ink, shaded };
}
type Target = ReturnType<typeof markTarget>;

function applyKakuroClue(
	puzzle: SquarePuzzle,
	{ layer, id }: Target,
	mark: OfKind<'kakuro-clue'>
) {
	layer.symbol[id] = [
		KakuroSymbol.BlackWithDiagonal,
		'kakuro',
		SymbolPass.AboveGrid,
	];
	const [, ne, , sw] = puzzle.point[id].surround;
	if (mark.down !== undefined) {
		layer.numberS[puzzle.corner_table[id][sw]] = [
			String(mark.down),
			NumberStyle.White,
		];
	}
	if (mark.across !== undefined) {
		layer.numberS[puzzle.corner_table[id][ne]] = [
			String(mark.across),
			NumberStyle.White,
		];
	}
}

function applyCircle({ layer, id }: Target, mark: OfKind<'circle'>) {
	const black = mark.fill === 'black';
	const cell = 'at' in mark;
	layer.symbol[id] = mark.direction
		? [FireflySymbol[mark.direction], 'firefly', SymbolPass.AboveGrid]
		: [
				black ? CircleSymbol.Black : CircleSymbol.White,
				cell ? 'circle_L' : 'circle_M',
				SymbolPass.AboveGrid,
		  ];
	if (mark.value !== undefined) {
		layer.number[id] = [
			String(mark.value),
			black ? NumberStyle.White : NumberStyle.Black,
			cell ? NumberMode.Medium : NumberMode.Normal,
		];
	}
}

function applyCellBorder(
	{ puzzle, point }: CellBoard,
	target: Target,
	mark: OfKind<'cell-border'>
) {
	const other = puzzle.point[point(mark.to)].surround;
	const shared = puzzle.point[target.id].surround.filter((id) =>
		other.includes(id)
	);
	if (shared.length !== 2) {
		throw new Error('Border must separate adjacent cells.');
	}
	const [start, end] = shared.sort((a, b) => a - b);
	target.line('lineE', start, end);
}

function applyCellSide(
	{ puzzle }: CellBoard,
	{ id, line }: Target,
	{ at, side }: OfKind<'cell-side'>
) {
	const { surround } = puzzle.point[id];
	const n = surround.length;
	if (!Number.isInteger(side) || side < 0 || side >= n) {
		throw new Error('Invalid Penpa cell side.');
	}
	// The tilings walk clockwise from the top (top-left for down triangles).
	// Penpa starts hexes at NW and walks up triangles counterclockwise.
	const index =
		n === 6 ? (side + 1) % n : at.representative?.up ? 2 - side : side;
	const a = surround[index];
	const b = surround[(index + 1) % n];
	line('lineE', Math.min(a, b), Math.max(a, b));
}

type SharedMark = OfKind<
	'shade' | 'number' | 'label' | 'circle' | 'corner-number'
>;

function applyCartesianMark(
	{ puzzle, point }: CartesianBoard,
	target: Target,
	mark: Exclude<SceneMark, SharedMark>
) {
	const { id, layer, colors, answer, line, ink } = target;
	const { x, y } = mark;
	switch (mark.kind) {
		case 'arrow':
			layer.number[id] = [
				`${mark.value ?? ''}_${ArrowDirection[mark.direction]}`,
				ink,
				NumberMode.Arrow,
			];
			break;
		case 'vertex-number':
			layer.number[id] = [
				String(mark.value),
				NumberStyle.WhiteCircle,
				NumberMode.Normal,
			];
			break;
		case 'kakuro-clue':
			applyKakuroClue(puzzle, target, mark);
			break;
		case 'dot':
			layer.symbol[id] = [
				CircleSymbol.White,
				'circle_S',
				SymbolPass.AboveGrid,
			];
			break;
		case 'bar': {
			const [dx, dy] = mark.vertical ? [0, 1] : [1, 0];
			line('line', point(x - dx, y - dy), point(x + dx, y + dy));
			break;
		}
		case 'path': {
			const next =
				mark.side === 'right' ? point(x + 2, y) : point(x, y + 2);
			line(
				'line',
				id,
				next,
				mark.double ? EdgeStyle.Double : EdgeStyle.Thick
			);
			break;
		}
		case 'vertex-line': {
			const [dx, dy] = vertexStep[mark.direction];
			line('lineE', id, point(x + 2 * dx, y + 2 * dy));
			break;
		}
		case 'triangle':
			if (answer) {
				colors.symbol[id] = window.Penpa.Color.BLUE_LIGHT;
			}
			layer.symbol[id] = [
				TriangleSymbol[mark.corner],
				'tri',
				SymbolPass.BelowGrid,
			];
			break;
		case 'border': {
			const [, ne, se, sw] = puzzle.point[id].surround;
			line('lineE', mark.side === 'right' ? ne : sw, se);
			break;
		}
		default:
			throw new Error('Unsupported Penpa mark.');
	}
}

export function applyMarks(board: CartesianBoard | CellBoard) {
	const { puzzle } = board;
	const coloredNumbers: ColoredNumber[] = [];
	const shades = new Set<number>();
	function applyShared(target: Target, mark: SharedMark) {
		const { id, layer, colors, answer, ink } = target;
		if (mark.kind === 'circle') {
			applyCircle(target, mark);
		} else if (mark.kind === 'corner-number') {
			const corner =
				puzzle.corner_table[id][puzzle.point[id].surround[0]];
			layer.numberS[corner] = [
				String(mark.value),
				target.shaded ? NumberStyle.White : NumberStyle.Black,
			];
		} else if (mark.kind === 'shade') {
			layer.surface[id] = SurfaceStyle.SolidBlack;
			if (mark.color) {
				colors.surface[id] = mark.color;
			} else if (answer) {
				colors.surface[id] = window.Penpa.Color.BLUE_LIGHT;
			}
		} else if (mark.kind === 'number' && mark.color) {
			coloredNumbers.push({
				point: puzzle.point[id],
				value: mark.value,
				color: mark.color,
			});
		} else {
			layer.number[id] = [String(mark.value), ink, NumberMode.Normal];
		}
	}

	// Ink depends on shading regardless of the order of marks in the scene.
	if (board.type === 'square') {
		for (const mark of board.marks) {
			if (mark.kind === 'shade') {
				shades.add(board.point(mark.x, mark.y));
			}
		}
		for (const mark of board.marks) {
			const id = board.point(mark.x, mark.y);
			const target = markTarget(puzzle, mark, id, shades.has(id));
			switch (mark.kind) {
				case 'circle':
				case 'corner-number':
				case 'shade':
				case 'number':
				case 'label':
					applyShared(target, mark);
					break;
				default:
					applyCartesianMark(board, target, mark);
			}
		}
	} else {
		for (const mark of board.marks) {
			if (mark.kind === 'shade') {
				shades.add(board.point(mark.at));
			}
		}
		for (const mark of board.marks) {
			const id = board.point('from' in mark ? mark.from : mark.at);
			const target = markTarget(puzzle, mark, id, shades.has(id));
			if (mark.kind === 'cell-border') {
				applyCellBorder(board, target, mark);
			} else if (mark.kind === 'cell-path') {
				const to = board.point(mark.to);
				target.line('line', Math.min(id, to), Math.max(id, to));
			} else if (mark.kind === 'cell-side') {
				applyCellSide(board, target, mark);
			} else {
				applyShared(target, mark);
			}
		}
	}
	return coloredNumbers;
}
