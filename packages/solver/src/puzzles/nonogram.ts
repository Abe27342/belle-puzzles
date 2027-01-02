import { registerClueLists } from '../catalog.js';
import type {
	LatticeAddress,
	TriangleRepresentative,
} from '../lib/lattice-address.js';
import {
	graphModel,
	hexagonalTiling,
	LatticePatch,
	renderCartesianGrid,
	sightLines,
	type Board,
	type BoardFace,
	triangularTiling,
	type CellMark,
	type Vector,
	createValueSceneRenderer,
	createCellValueModel,
	outputFactories,
	type ContextExtended,
	type EdgeTile,
	type CellValueSolution,
	type CartesianScene,
	type SceneMark,
	type Solver,
	rectangularBoard,
} from '../lib/index.js';

export interface NonogramRun {
	length: number;
	colorId: number;
}

const namedColors = new Map(
	Object.entries({
		black: '#000000',
		gray: '#808080',
		red: '#ff0000',
		orange: '#ffa500',
		yellow: '#ffff00',
		green: '#008000',
		blue: '#0000ff',
		indigo: '#4b0082',
		violet: '#ee82ee',
		purple: '#800080',
		pink: '#ffc0cb',
		brown: '#a52a2a',
	})
);

type Geometry = Board['gridType'];
type Palette = { symbol: string; color: string }[];
const runInstructions = `Separate lists with blank lines. Use one line per clue, spaces between runs, and 0 for no runs. For color, repeat the lists with one symbol per run (0 for no runs), then add a palette with one "symbol = color" per line. Use #RGB, #RRGGBB, or one of: ${[
	...namedColors.keys(),
].join(', ')}.`;

export class NonogramPuzzle<B extends Board<Geometry> = Board<'square'>> {
	static readonly registration = registerClueLists('Nonogram', ['Edel'], {
		square: {
			fromText: NonogramPuzzle.fromText,
			instructions: `Enter row clues first (left to right), then column clues (top to bottom). ${runInstructions}`,
			example: `4
2 2 2
1 4 1
2 2 2
4
2
2 2 2
6

1
3 2
2 1 2 1
1 3 1 3
1 3 1 3
2 1 2 1
3 2
1

r
r y r
r y r
r y r
r
g
g g g
g

g
r g
r y r g
r y r g
r y r g
r y r g
r g
g

r = red
y = yellow
g = green`,
		},
		hexagonal: {
			fromText: NonogramPuzzle.fromHexagonal,
			instructions: `Enter three lists for a hexagon with equal opposite sides. Read rows rightward (top to bottom), then diagonals up-left and down-left (each list from left to right). ${runInstructions}`,
			example: `2
3
2 2 2
2 1 2
2
3
2

0
2 2
3 2
2 2 1
1 1 2
4
1

1
4
2 1 1
1 2 2
2 3
2 2
0

r
r
r y r
r y r
g
g
g

0
g r
g r
g y r
r y r
r
r

r
r
r y r
r y g
r g
r g
0

r = red
y = orange
g = green`,
		},
		triangular: {
			fromText: NonogramPuzzle.fromTriangular,
			instructions: `Enter three equally long lists for an upright triangle, or start with "hexagon" on its own line for a hexagon with equal opposite sides. Each triangle counts as one cell. Read rows rightward (top to bottom), then diagonals up-left and down-left (each list from left to right). ${runInstructions}`,
			example: `1
3
2 2
2 2
9

1
3
2 2
2 2
9

9
2 2
2 2
3
1`,
		},
	});

	readonly lines: BoardFace<B['gridType']>[][][];

	private constructor(
		readonly board: B,
		readonly clues: NonogramRun[][][],
		private readonly palette: Palette
	) {
		this.lines = sightLines(board).axes;
		if (board.gridType !== 'square') {
			// Read both diagonal families from left to right, with runs pointing inward.
			const column = ({ x, representative }: BoardFace['address']) =>
				x + (representative?.up === false ? 1 : 0);
			this.lines[1].sort(
				([a], [b]) => column(a.address) - column(b.address)
			);
			for (const line of this.lines[1]) {
				line.reverse();
			}
			this.lines[2].sort(
				([a], [b]) =>
					a.address.x + a.address.y - b.address.x - b.address.y
			);
		}
	}

	get grid() {
		return this.board.graph;
	}
	get rows() {
		return this.clues[0];
	}
	get columns() {
		return this.clues[1];
	}

	static fromText(text: string) {
		const { clues, palette } = parseClues(text, ['row', 'column']);
		return new NonogramPuzzle(
			rectangularBoard({
				faceWidth: clues[1].length,
				faceHeight: clues[0].length,
			}),
			clues,
			palette
		);
	}

	static fromTriangular(text: string) {
		const header = /^\s*hexagon[ \t]*\r?\n/i;
		const hexagon = header.test(text);
		const { clues, palette } = parseClues(text.replace(header, ''), [
			'row',
			'up-left',
			'down-left',
		]);
		const [height, width, diagonals] = clues.map((axis) => axis.length);
		if (!hexagon && (height !== width || height !== diagonals)) {
			throw new Error(
				'An equilateral triangle requires three equally long clue lists.'
			);
		}
		// A parallelogram of triangular cells spans height + width diagonal strips.
		// Keep one corner for a triangle, or clip both ends equally for a hexagon.
		const cut = hexagon ? (height + width - diagonals) / 2 : height;
		if (
			hexagon &&
			(!Number.isInteger(cut) ||
				cut <= 0 ||
				cut >= Math.min(height, width))
		) {
			throw new Error(
				`Cannot form a triangular-grid hexagon from ${height}, ${width}, ${diagonals} lines.`
			);
		}
		const cells: LatticeAddress<TriangleRepresentative>[] = [];
		for (let y = 0; y < height; y++) {
			for (
				let x = Math.max(-1, cut - 1 - y);
				x < Math.min(width, cut - 1 + diagonals - y);
				x++
			) {
				// A down triangle belongs to the next up-left strip.
				if (x >= 0) {
					cells.push({ x, y, representative: { up: true } });
				}
				if (x + 1 < width) {
					cells.push({ x, y, representative: { up: false } });
				}
			}
		}
		return new NonogramPuzzle(
			{
				gridType: 'triangular',
				graph: new LatticePatch(triangularTiling, cells),
			},
			clues,
			palette
		);
	}

	static fromHexagonal(text: string) {
		const { clues, palette } = parseClues(text, [
			'row',
			'up-left',
			'down-left',
		]);
		const [height, width, diagonals] = clues.map((axis) => axis.length);
		// Clip equal corners off the x/y parallelogram to leave the requested x+y span.
		const cut = (height + width - 1 - diagonals) / 2;
		if (
			!Number.isInteger(cut) ||
			cut < 0 ||
			cut >= Math.min(height, width)
		) {
			throw new Error(
				`Cannot form a hexagon with equal opposite sides from ${height}, ${width}, ${diagonals} lines.`
			);
		}
		const cells: LatticeAddress[] = [];
		for (let y = 0; y < height; y++) {
			for (
				let x = Math.max(0, cut - y);
				x < Math.min(width, cut + diagonals - y);
				x++
			) {
				cells.push({ x, y });
			}
		}
		return new NonogramPuzzle(
			{
				gridType: 'hexagonal',
				graph: new LatticePatch(hexagonalTiling, cells),
			},
			clues,
			palette
		);
	}

	build(context: ContextExtended<string>, solver: Solver<string>) {
		const values = [0, ...this.palette.map((_, i) => i + 1)];
		const { board } = this;
		const output =
			board.gridType === 'square'
				? outputFactories.faceOnlyGrid(board.graph)
				: undefined;
		const model = createCellValueModel(
			context,
			solver,
			{ board, output },
			{
				values,
				glyphs: Object.fromEntries(
					values.map((id) => [
						id,
						id === 0 ? '.' : this.palette[id - 1].symbol,
					])
				),
			}
		);
		model.renderScene = (solution) => this.renderScene(solution);
		for (const [axis, lines] of this.lines.entries()) {
			for (const [i, line] of lines.entries()) {
				const runs = this.clues[axis][i];
				const starts = context.ints(runs, {
					min: 0,
					max: line.length - 1,
				});
				for (const [j, run] of runs.entries()) {
					const end = starts.forceGet(run).add(run.length);
					const next = runs[j + 1];
					// Only successive runs of the same color require a gap.
					solver.add(
						next
							? end
									.add(next.colorId === run.colorId ? 1 : 0)
									.le(starts.forceGet(next))
							: end.le(line.length)
					);
				}
				for (const [position, face] of line.entries()) {
					for (let color = 1; color <= this.palette.length; color++) {
						const covering = runs
							.filter((run) => run.colorId === color)
							.map((run) => {
								const start = starts.forceGet(run);
								return start
									.le(position)
									.and(start.add(run.length).gt(position));
							});
						solver.add(
							context.Iff(
								model.variables.forceGet(face).eq(color),
								context.Some(covering)
							)
						);
					}
				}
			}
		}
		return graphModel(model, (display) => {
			if (board.gridType === 'square') {
				return renderCartesianGrid(board.graph, display);
			}
			const offsets = this.lines[0].map(([first]) => first.center.x);
			const separator = board.gridType === 'triangular' ? '' : ' ';
			const left = Math.min(...offsets);
			return this.lines[0]
				.map(
					(row, i) =>
						' '.repeat(offsets[i] - left) +
						row
							.map((face) => display.faces.get(face))
							.join(separator)
				)
				.join('\n');
		});
	}

	preview() {
		return this.renderScene();
	}

	renderScene(solution?: CellValueSolution<number, B['gridType']>) {
		const renderBoard = createValueSceneRenderer<Geometry, number>(
			this.board,
			{
				tile: (id) =>
					id === 0
						? { kind: 'blank' }
						: { kind: 'shade', color: this.palette[id - 1].color },
			}
		);
		const clueTiles = (runs: NonogramRun[]): ClueTile[] =>
			runs.length
				? runs.map(({ length, colorId }) => ({
						kind: 'number',
						value: length,
						color: this.palette[colorId - 1].color,
				  }))
				: [{ kind: 'number', value: 0 }];
		const scene = renderBoard(solution);
		const tiles = this.clues.map((axis) => axis.map(clueTiles));
		if (scene.type === 'square') {
			return addGutterClues(scene, tiles[0], tiles[1]);
		}
		const [a, b] = this.board.graph.basis;
		const outward = [a.negate(), b, a.subtract(b)];
		if (scene.type === 'triangular') {
			addLatticeGutters<TriangleRepresentative>(
				scene,
				this.lines,
				tiles,
				outward,
				({ x, y, representative }) => {
					if (!representative) {
						throw new Error('Expected a triangle orientation.');
					}
					return { x, y, representative };
				}
			);
		} else {
			addLatticeGutters<never>(
				scene,
				this.lines,
				tiles,
				outward,
				({ x, y }) => ({ x, y })
			);
		}
		return scene;
	}
}

function parseClues(text: string, axes: string[]) {
	const sections = text
		.replace(/\r\n?/g, '\n')
		.trim()
		.split(/\n(?:[ \t]*\n)+/)
		.map((section) => section.split('\n').map((line) => line.trim()));
	if (
		sections.length !== axes.length &&
		sections.length !== 2 * axes.length + 1
	) {
		const count = axes.length === 2 ? 'two' : 'three';
		throw new Error(
			`Expected ${count} clue lists, optionally followed by ${count} color lists and a palette`
		);
	}
	const key = sections[2 * axes.length];
	const palette: Palette = [];
	const ids = new Map<string, number>();
	if (key) {
		for (const line of key) {
			const match = /^([^\s=])\s*=\s*(\S+)$/u.exec(line);
			if (!match) {
				throw new Error(`Invalid palette entry: ${line}`);
			}
			const [, symbol, raw] = match;
			if (symbol === '.' || symbol === '0' || ids.has(symbol)) {
				throw new Error(
					`Reserved or duplicate palette symbol: ${symbol}`
				);
			}
			let color = namedColors.get(raw.toLowerCase()) ?? raw.toLowerCase();
			if (/^#[0-9a-f]{3}$/.test(color)) {
				color = color.replace(/[0-9a-f]/g, '$&$&');
			}
			if (!/^#[0-9a-f]{6}$/.test(color)) {
				throw new Error(`Invalid palette color for ${symbol}: ${raw}`);
			}
			if (palette.some((entry) => entry.color === color)) {
				throw new Error(`Duplicate palette color: ${color}`);
			}
			ids.set(symbol, palette.push({ symbol, color }));
		}
	} else {
		palette.push({ symbol: '#', color: '#000000' });
	}

	function parseLines(axis: string, lines: string[], colors?: string[]) {
		if (colors && colors.length !== lines.length) {
			throw new Error(`Expected ${lines.length} ${axis} color lines`);
		}
		return lines.map((line, i) => {
			const where = `${axis} ${i + 1}`;
			const tokens = line === '0' ? [] : line.split(/\s+/);
			const colorLine = colors?.[i];
			const symbols = colorLine === '0' ? [] : colorLine?.split(/\s+/);
			if (symbols && tokens.length !== symbols.length) {
				throw new Error(
					`${where}: expected ${tokens.length} color symbols, got ${symbols.length}`
				);
			}
			return tokens.map((token, j) => {
				const length = Number(token);
				if (
					!/^\d+$/.test(token) ||
					!Number.isSafeInteger(length) ||
					length < 1
				) {
					throw new Error(`${where}: invalid run length ${token}`);
				}
				const colorId = symbols ? ids.get(symbols[j]) : 1;
				if (colorId === undefined) {
					throw new Error(
						`${where}: unknown color symbol ${symbols?.[j]}`
					);
				}
				return { length, colorId };
			});
		});
	}
	return {
		clues: axes.map((axis, i) =>
			parseLines(axis, sections[i], sections[i + axes.length])
		),
		palette,
	};
}

type ClueTile = { kind: 'number'; value: number; color?: string };

function addLatticeGutters<R>(
	scene: { cells: LatticeAddress<R>[]; marks: CellMark<R>[] },
	lines: BoardFace[][][],
	tiles: ClueTile[][][],
	outward: Vector[],
	address: (at: BoardFace['address']) => LatticeAddress<R>
) {
	const marks: CellMark<R>[] = [];
	for (const [axis, family] of lines.entries()) {
		for (const [i, [first]] of family.entries()) {
			const clues = tiles[axis][i];
			const gutter = [
				...first.extendLine(outward[axis], clues.length),
			].reverse();
			for (const [j, face] of gutter.entries()) {
				const tile = clues[j];
				const at = address(face.address);
				scene.cells.push(at);
				marks.push({ ...tile, at, layer: 'given' });
				// A clue cell can share more than one edge with the board.
				for (const neighbor of face.neighbors()) {
					marks.push({
						kind: 'cell-border',
						from: address(neighbor.address),
						to: at,
						layer: 'given',
					});
				}
			}
		}
	}
	scene.marks = [...marks, ...scene.marks];
}

/**
 * Given a scene representing the nonogram board, returns a scene with added clues on the left and top gutters.
 */
function addGutterClues(
	board: CartesianScene,
	rows: ClueTile[][],
	columns: ClueTile[][]
): CartesianScene {
	const left = Math.max(...rows.map((line) => line.length));
	const top = Math.max(...columns.map((line) => line.length));
	const marks: SceneMark[] = [];
	const place = (
		x: number,
		y: number,
		tile:
			| ClueTile
			| { kind: 'shade' }
			| Extract<EdgeTile, { kind: 'border' }>
	) => marks.push({ ...tile, layer: 'given', x: 2 * x + 1, y: 2 * y + 1 });

	const cells = [];
	for (let y = -top; y < rows.length; y++) {
		for (let x = -left; x < columns.length; x++) {
			cells.push({ x, y });
			if (x < 0 && y < 0) {
				place(x, y, { kind: 'shade' });
			}
		}
	}
	rows.forEach((line, i) => {
		line.forEach((tile, j) => place(j - line.length, i, tile));
		place(-1, i, { kind: 'border', side: 'right' });
	});
	columns.forEach((line, i) => {
		line.forEach((tile, j) => place(i, j - line.length, tile));
		place(i, -1, { kind: 'border', side: 'bottom' });
	});
	return { type: 'square', cells, marks: [...marks, ...board.marks] };
}
