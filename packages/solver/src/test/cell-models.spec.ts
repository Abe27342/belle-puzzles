import { expect, it } from 'vitest';
import {
	createBinaryCellModel,
	createCellValueModel,
	materializeBoard,
	parseGrid,
	withBoardTextOutput,
} from '../index.js';
import { createShadingModel, Shade } from '../lib/grid/shading.js';
import { solve, SolverSession } from '../runtime/index.js';

it('allows repeated values but excludes gaps in the integer domain', async () => {
	const board = materializeBoard(parseGrid('..', 'square'));
	const [a, b] = board.graph.faces();
	const session = new SolverSession({
		build(context, solver) {
			const model = createCellValueModel(
				context,
				solver,
				{ board },
				{
					values: [1, 3],
					fixedValues: [[a, 3]],
				}
			);
			solver.add(model.variables.forceGet(b).gt(1));
			return withBoardTextOutput(board, model);
		},
	});
	expect(await session.nextSolution()).toMatchObject({
		status: 'sat',
		solution: new Map([
			[a, 3],
			[b, 3],
		]),
	});
	expect(await session.nextSolution()).toEqual({ status: 'unsat' });
});

it('keeps binary fixes, selections and free cells distinct on a hex board', async () => {
	const board = materializeBoard(parseGrid('| . . . .', 'hexagonal'));
	const [fixed, selected, free, omitted] = board.graph.faces();
	const session = new SolverSession({
		build(context, solver) {
			const model = createBinaryCellModel(
				context,
				solver,
				{ board },
				{
					faces: [fixed, selected, free],
					fixedValues: [[fixed, 1]],
					scene: { givens: new Map([[free, 0]]) },
				}
			);
			solver.add(model.isSelected(selected));
			return withBoardTextOutput(board, model);
		},
	});
	const values = new Set<number>();
	for (let i = 0; i < 2; i++) {
		const result = await session.nextSolution();
		if (result.status !== 'sat') {
			throw new Error('Expected a free cell');
		}
		expect(result.solution.has(omitted)).toBe(false);
		expect(result.solution.get(fixed)).toBe(1);
		expect(result.solution.get(selected)).toBe(1);
		values.add(result.solution.get(free)!);
	}
	expect(values).toEqual(new Set([0, 1]));
	expect(await session.nextSolution()).toEqual({ status: 'unsat' });
});

it('allows all 16 shadings, including diagonal, touching and uniform colors', async () => {
	const board = materializeBoard(parseGrid('..\n..', 'square'));
	const [face] = board.graph.faces();
	const session = new SolverSession({
		build(context, solver) {
			const model = createShadingModel(context, solver, {
				board,
				cellGivens: { givens: new Map([[face, 1]]) },
			});
			return withBoardTextOutput(board, model);
		},
	});
	const assignments = new Set<string>();
	for (let i = 0; i < 16; i++) {
		const result = await session.nextSolution();
		if (result.status !== 'sat') {
			throw new Error('Missing shading');
		}
		assignments.add([...result.solution.values()].join(''));
	}
	expect(assignments.size).toBe(16);
	expect(await session.nextSolution()).toEqual({ status: 'unsat' });
});

it('maps shade predicates to integer values and honors explicit fixes', async () => {
	const board = materializeBoard(parseGrid('...', 'square'));
	const [a, b, c] = board.graph.faces();
	const result = await solve({
		build(context, solver) {
			const model = createShadingModel(
				context,
				solver,
				{ board },
				{
					fixedValues: [[a, Shade.White]],
				}
			);
			solver.add(model.isBlack(b), model.isWhite(c));
			return withBoardTextOutput(board, model);
		},
	});
	expect(result).toMatchObject({
		status: 'sat',
		solution: new Map([
			[a, 0],
			[b, 1],
			[c, 0],
		]),
	});
});
