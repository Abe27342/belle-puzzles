import { registerPuzzle } from '../catalog.js';
import {
	Arith,
	CartesianGridPuzzle,
	createFaceValueModel,
	ForceGetMap,
	outputFactories,
	type ContextExtended,
	type FaceValueSolution,
	type PuzzleScene,
	type SceneMark,
	type Solver,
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

export class NonogramPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<number>
> {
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
			gridFormat: 'clue-lists',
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
			{ faceWidth: columns.length, faceHeight: rows.length },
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
				if (!match) throw new Error(`Invalid palette entry: ${line}`);
				const [, symbol, raw] = match;
				if (symbol === '.' || symbol === '0' || ids.has(symbol)) {
					throw new Error(
						`Reserved or duplicate palette symbol: ${symbol}`
					);
				}
				let color =
					namedColors.get(raw.toLowerCase()) ?? raw.toLowerCase();
				if (/^#[0-9a-f]{3}$/.test(color))
					color = color.replace(/[0-9a-f]/g, '$&$&');
				if (!/^#[0-9a-f]{6}$/.test(color))
					throw new Error(
						`Invalid palette color for ${symbol}: ${raw}`
					);
				if (palette.some((entry) => entry.color === color))
					throw new Error(`Duplicate palette color: ${color}`);
				ids.set(symbol, palette.push({ symbol, color }));
			}
		} else {
			palette.push({ symbol: '#', color: '#000000' });
		}

		function parseLines(axis: string, lines: string[], colors?: string[]) {
			if (colors && colors.length !== lines.length)
				throw new Error(`Expected ${lines.length} ${axis} color lines`);
			return lines.map((line, i) => {
				const where = `${axis} ${i + 1}`;
				const tokens = line === '0' ? [] : line.split(/\s+/);
				const colorLine = colors?.[i];
				const symbols =
					colorLine === '0' ? [] : colorLine?.split(/\s+/);
				if (symbols && tokens.length !== symbols.length)
					throw new Error(
						`${where}: expected ${tokens.length} color symbols, got ${symbols.length}`
					);
				return tokens.map((token, j) => {
					const length = Number(token);
					if (
						!/^\d+$/.test(token) ||
						!Number.isSafeInteger(length) ||
						length < 1
					)
						throw new Error(
							`${where}: invalid run length ${token}`
						);
					const colorId = symbols ? ids.get(symbols[j]) : 1;
					if (colorId === undefined)
						throw new Error(
							`${where}: unknown color symbol ${symbols?.[j]}`
						);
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

	override build(context: ContextExtended<string>, solver: Solver<string>) {
		const values = [0, ...this.palette.map((_, i) => i + 1)];
		const model = createFaceValueModel(context, solver, this, {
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

	renderScene(solution: FaceValueSolution<number>): PuzzleScene {
		const left = Math.max(1, ...this.rows.map((runs) => runs.length));
		const top = Math.max(1, ...this.columns.map((runs) => runs.length));
		const marks: SceneMark[] = [];
		const addClues = (
			runs: NonogramRun[],
			x: number,
			y: number,
			dx: number,
			dy: number
		) => {
			if (!runs.length) {
				marks.push({
					kind: 'number',
					layer: 'given',
					x: 2 * x + 1,
					y: 2 * y + 1,
					value: 0,
				});
			}
			for (const run of runs) {
				marks.push({
					kind: 'number',
					layer: 'given',
					x: 2 * x + 1,
					y: 2 * y + 1,
					value: run.length,
					color: this.palette[run.colorId - 1].color,
				});
				x += dx;
				y += dy;
			}
		};
		for (let y = 0; y < top; y++) {
			for (let x = 0; x < left; x++) {
				marks.push({
					kind: 'shade',
					layer: 'given',
					x: 2 * x + 1,
					y: 2 * y + 1,
				});
			}
		}
		this.rows.forEach((runs, i) => {
			const y = top + i;
			addClues(runs, left - Math.max(1, runs.length), y, 1, 0);
			marks.push({
				kind: 'border',
				side: 'right',
				layer: 'given',
				x: 2 * left - 1,
				y: 2 * y + 1,
			});
		});
		this.columns.forEach((runs, i) => {
			const x = left + i;
			addClues(runs, x, top - Math.max(1, runs.length), 0, 1);
			marks.push({
				kind: 'border',
				side: 'bottom',
				layer: 'given',
				x: 2 * x + 1,
				y: 2 * top - 1,
			});
		});
		for (const [face, id] of solution) {
			if (id !== 0)
				marks.push({
					kind: 'shade',
					layer: 'answer',
					x: face.center.x + 2 * left,
					y: face.center.y + 2 * top,
					color: this.palette[id - 1].color,
				});
		}
		return {
			faceWidth: left + this.grid.faceWidth,
			faceHeight: top + this.grid.faceHeight,
			marks,
		};
	}
}
