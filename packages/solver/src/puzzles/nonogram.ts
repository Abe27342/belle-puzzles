import { registerPuzzle } from '../catalog.js';
import {
	Arith,
	PreviewPuzzle,
	createValueSceneRenderer,
	createCellValueModel,
	ForceGetMap,
	outputFactories,
	type ContextExtended,
	type EdgeTile,
	type FaceTile,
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

export class NonogramPuzzle extends PreviewPuzzle<CellValueSolution<number>> {
	static readonly example = `
4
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
g = green
`.trim();

	static {
		registerPuzzle({
			name: 'Nonogram',
			aliases: ['Edel'],
			syntax: 'clue-lists',
			instructions: `Enter row clues first (which constrain cells left-to-right), then column clues (which constrain cells top-to-bottom), separated by a blank line. Use one line per row or column, spaces between run lengths, and 0 for no runs. For color, add three additional blank-line-separated sections: row symbols, column symbols (one symbol per run, or 0 for no runs), and a palette with one "symbol = color" per line. Use #RGB, #RRGGBB, or one of: ${[
				...namedColors.keys(),
			].join(', ')}.`,
			parser: NonogramPuzzle,
		});
	}

	private constructor(
		readonly rows: NonogramRun[][],
		readonly columns: NonogramRun[][],
		private readonly palette: { symbol: string; color: string }[]
	) {
		super(
			rectangularBoard({
				faceWidth: columns.length,
				faceHeight: rows.length,
			}),
			outputFactories.faceOnlyGrid
		);
	}

	static fromText(text: string) {
		const sections = text
			.replace(/\r\n?/g, '\n')
			.trim()
			.split(/\n(?:[ \t]*\n)+/)
			.map((section) => section.split('\n').map((line) => line.trim()));
		if (sections.length !== 2 && sections.length !== 5) {
			throw new Error(
				'Expected two clue lists, optionally followed by two color lists and a palette'
			);
		}
		const [rowLines, columnLines, rowColors, columnColors, key] = sections;
		const palette: { symbol: string; color: string }[] = [];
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
				let color =
					namedColors.get(raw.toLowerCase()) ?? raw.toLowerCase();
				if (/^#[0-9a-f]{3}$/.test(color)) {
					color = color.replace(/[0-9a-f]/g, '$&$&');
				}
				if (!/^#[0-9a-f]{6}$/.test(color)) {
					throw new Error(
						`Invalid palette color for ${symbol}: ${raw}`
					);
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
				const symbols =
					colorLine === '0' ? [] : colorLine?.split(/\s+/);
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
						throw new Error(
							`${where}: invalid run length ${token}`
						);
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
		return new NonogramPuzzle(
			parseLines('row', rowLines, rowColors),
			parseLines('column', columnLines, columnColors),
			palette
		);
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const values = [0, ...this.palette.map((_, i) => i + 1)];
		const model = createCellValueModel(context, solver, this, {
			values,
			glyphs: Object.fromEntries(
				values.map((id) => [
					id,
					id === 0 ? '.' : this.palette[id - 1].symbol,
				])
			),
		});
		model.renderScene = (solution) => this.renderScene(solution);

		const faceAssignments = model.variables;

		const rowRuns = context.ints(this.rows.flat(), {
			min: 0,
			max: this.grid.faceWidth - 1,
		});
		const colRuns = context.ints(this.columns.flat(), {
			min: 0,
			max: this.grid.faceHeight - 1,
		});

		const enforceRuns = (
			constraints: NonogramRun[][],
			variables: ForceGetMap<NonogramRun, Arith<string>>,
			lineLength: number
		) => {
			for (const singleLineConstraints of constraints) {
				let prev: NonogramRun | undefined;
				for (const current of singleLineConstraints) {
					if (prev) {
						solver.add(
							variables
								.forceGet(prev)
								.add(
									prev.length +
										(prev.colorId === current.colorId
											? 1
											: 0)
								)
								.le(variables.forceGet(current))
						);
					}
					prev = current;
				}

				const last = singleLineConstraints.at(-1);
				if (last) {
					solver.add(
						variables.forceGet(last).add(last.length).le(lineLength)
					);
				}
			}
		};

		for (const face of this.grid.faces()) {
			const [x, y] = face.coord();
			for (
				let colorIndex = 0;
				colorIndex < this.palette.length;
				colorIndex++
			) {
				const colorAssignment = colorIndex + 1;
				const enforceIndicatorMatchesPosition = (
					lineConstraints: NonogramRun[],
					indicators: ForceGetMap<NonogramRun, Arith<string>>,
					position: number
				) => {
					const matchingColors = lineConstraints.filter(
						(run) => run.colorId === colorAssignment
					);
					solver.add(
						context.Iff(
							faceAssignments.forceGet(face).eq(colorAssignment),
							context.Some(
								matchingColors.map((run) => {
									const runVar = indicators.forceGet(run);
									return runVar
										.le(position)
										.and(
											runVar.add(run.length).gt(position)
										);
								})
							)
						)
					);
				};

				enforceIndicatorMatchesPosition(this.rows[y], rowRuns, x);
				enforceIndicatorMatchesPosition(this.columns[x], colRuns, y);
			}
		}

		enforceRuns(this.rows, rowRuns, this.grid.faceWidth);
		enforceRuns(this.columns, colRuns, this.grid.faceHeight);

		return model;
	}

	preview() {
		return this.renderScene();
	}

	renderScene(solution?: CellValueSolution<number>): CartesianScene {
		const renderBoard = createValueSceneRenderer(this.board, {
			tile: (id) =>
				id === 0
					? { kind: 'blank' }
					: { kind: 'shade', color: this.palette[id - 1].color },
		});
		const clueTiles = (runs: NonogramRun[]): ClueTile[] =>
			runs.length
				? runs.map(({ length, colorId }) => ({
						kind: 'number',
						value: length,
						color: this.palette[colorId - 1].color,
				  }))
				: [{ kind: 'number', value: 0 }];
		return addGutterClues(
			renderBoard(solution),
			this.rows.map(clueTiles),
			this.columns.map(clueTiles)
		);
	}
}

type ClueTile = Exclude<FaceTile, { kind: 'blank' }>;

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
		tile: ClueTile | Extract<EdgeTile, { kind: 'border' }>
	) => marks.push({ ...tile, layer: 'given', x: 2 * x + 1, y: 2 * y + 1 });

	for (let y = 0; y < top; y++) {
		for (let x = 0; x < left; x++) {
			place(x, y, { kind: 'shade' });
		}
	}
	rows.forEach((line, i) => {
		line.forEach((tile, j) => place(left - line.length + j, top + i, tile));
		place(left - 1, top + i, { kind: 'border', side: 'right' });
	});
	columns.forEach((line, i) => {
		line.forEach((tile, j) => place(left + i, top - line.length + j, tile));
		place(left + i, top - 1, { kind: 'border', side: 'bottom' });
	});
	for (const mark of board.marks) {
		marks.push({ ...mark, x: mark.x + 2 * left, y: mark.y + 2 * top });
	}
	return {
		type: 'square',
		faceWidth: board.faceWidth + left,
		faceHeight: board.faceHeight + top,
		marks,
	};
}
