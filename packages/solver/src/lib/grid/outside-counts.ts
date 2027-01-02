import {
	CellValuePuzzle,
	rectangularBoard,
	type CreateOutput,
} from '../cartesian-grid-puzzle.js';
import type { GridFace } from '../graph/index.js';
import type { ContextExtended } from '../puzzle.js';
import { parseDecimalInteger } from '../puzzle-numbers.js';
import type { CartesianScene, SceneMark, FaceTile } from '../scene/scene.js';
import { createValueSceneRenderer } from '../scene/value-scene.js';
import { parseRectangle } from '../text-grid.js';
import { gridCells, squareGridSize } from './ast.js';
import type { CellValueSolution } from './cell-value-model.js';
import type { Bool, Solver } from 'z3-solver';

export interface OutsideCounts {
	rows: (number | undefined)[];
	columns: (number | undefined)[];
}

export const outsideCountInstructions =
	'Put column counts across the top and row counts down the left. Use . for the top-left corner and omitted counts, and [10] for a multi-digit count.';

/** Strip the gutters before constructing the graph, keeping board coordinates zero-based. */
export function parseOutsideCounts(text: string) {
	const document = parseRectangle(text, 1);
	const { width, height } = squareGridSize(document);
	if (width < 2 || height < 2) {
		throw new Error('Expected a board with top and left count gutters.');
	}
	const board = rectangularBoard({
		faceWidth: width - 1,
		faceHeight: height - 1,
	});
	const cells = new Map<GridFace, string>();
	const counts: OutsideCounts = { rows: [], columns: [] };
	for (const {
		address: { x, y },
		slots: [{ value }],
	} of gridCells(document)) {
		if (x && y) {
			cells.set(board.graph.getFace([x - 1, y - 1]), value);
		} else if (!x && !y) {
			if (value !== '.') {
				throw new Error('Expected . in the top-left corner.');
			}
		} else {
			const count = parseDecimalInteger(value);
			if (
				value !== '.' &&
				(count === undefined || count > (x ? height : width) - 1)
			) {
				throw new Error(`Invalid outside count at ${x},${y}: ${value}`);
			}
			(x ? counts.columns : counts.rows).push(count);
		}
	}
	return { board, cells, counts };
}

export function addCountGutters(
	scene: CartesianScene,
	counts: OutsideCounts
): CartesianScene {
	const cells = [{ x: -1, y: -1 }, ...scene.cells];
	const marks: SceneMark[] = [
		{ kind: 'shade', x: -1, y: -1, layer: 'given' },
	];
	function place(x: number, y: number, count?: number) {
		cells.push({ x, y });
		const center = { x: 2 * x + 1, y: 2 * y + 1 };
		marks.push({
			...center,
			kind: 'border',
			side: x < 0 ? 'right' : 'bottom',
			layer: 'given',
		});
		if (count !== undefined) {
			marks.push({
				...center,
				kind: 'number',
				value: count,
				layer: 'given',
			});
		}
	}
	counts.rows.forEach((count, y) => place(-1, y, count));
	counts.columns.forEach((count, x) => place(x, -1, count));
	return { ...scene, cells, marks: [...marks, ...scene.marks] };
}

export abstract class OutsideCountPuzzle extends CellValuePuzzle<0 | 1> {
	constructor(
		readonly input: ReturnType<typeof parseOutsideCounts>,
		output?: CreateOutput
	) {
		super(input.board, output);
	}

	override preview() {
		return addCountGutters(super.preview(), this.input.counts);
	}

	protected countLines(
		context: ContextExtended<string>,
		solver: Solver<string>,
		selected: (face: GridFace) => Bool<string>
	) {
		const { rows, columns } = this.input.counts;
		for (const [lines, counts] of [
			[this.grid.faceRows(), rows],
			[this.grid.faceColumns(), columns],
		] as const) {
			let index = 0;
			for (const line of lines) {
				const count = counts[index++];
				if (count !== undefined) {
					solver.add(context.Exactly(line.map(selected), count));
				}
			}
		}
	}

	protected renderWithCounts(tile: (value: 0 | 1) => FaceTile) {
		const render = createValueSceneRenderer<'square', 0 | 1>(this.board, {
			...this.cellGivens,
			tile,
		});
		return (solution: CellValueSolution<0 | 1>) =>
			addCountGutters(render(solution), this.input.counts);
	}
}
