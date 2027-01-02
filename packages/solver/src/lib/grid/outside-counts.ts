import {
	CellValuePuzzle,
	type CreateOutput,
} from '../cartesian-grid-puzzle.js';
import type { GridFace } from '../graph/index.js';
import type { ContextExtended } from '../puzzle.js';
import { parseDecimalInteger } from '../puzzle-numbers.js';
import type { FaceTile, SceneMark } from '../scene/scene.js';
import { createValueSceneRenderer } from '../scene/value-scene.js';
import type { CellValueSolution } from './cell-value-model.js';
import {
	framedScene,
	frameInstructions,
	parseFramedGrid,
} from './framed-grid.js';
import type { Bool, Solver } from 'z3-solver';

export const outsideCountInstructions = `${frameInstructions} Put totals above columns and left of rows. Use [10] for a multi-digit count.`;

export function parseOutsideCounts(text: string) {
	const { board, gutters, inwardLine } = parseFramedGrid(text);
	const counts = [];
	const marks: SceneMark[] = [];
	for (const [point, token] of gutters) {
		const { x, y } = point;
		const line = inwardLine(point);
		const count = parseDecimalInteger(token);
		if (
			(x !== -1 && y !== -1) ||
			count === undefined ||
			count > line.length
		) {
			throw new Error(`Invalid outside count at ${point}: ${token}`);
		}
		counts.push({ line, count });
		marks.push({
			kind: 'number',
			layer: 'given',
			x: 2 * x + 1,
			y: 2 * y + 1,
			value: count,
		});
	}
	return { board, counts, marks };
}

export abstract class OutsideCountPuzzle extends CellValuePuzzle<0 | 1> {
	constructor(
		readonly input: ReturnType<typeof parseOutsideCounts>,
		output?: CreateOutput
	) {
		super(input.board, output);
	}

	override preview() {
		return framedScene(
			this.grid,
			[...this.input.marks, ...super.preview().marks],
			'top-left'
		);
	}

	protected countLines(
		context: ContextExtended<string>,
		solver: Solver<string>,
		selected: (face: GridFace) => Bool<string>
	) {
		for (const { line, count } of this.input.counts) {
			solver.add(context.Exactly(line.map(selected), count));
		}
	}

	protected renderWithCounts(tile: (value: 0 | 1) => FaceTile) {
		const render = createValueSceneRenderer<'square', 0 | 1>(this.board, {
			...this.cellGivens,
			tile,
		});
		return (solution: CellValueSolution<0 | 1>) =>
			framedScene(
				this.grid,
				[...this.input.marks, ...render(solution).marks],
				'top-left'
			);
	}
}
