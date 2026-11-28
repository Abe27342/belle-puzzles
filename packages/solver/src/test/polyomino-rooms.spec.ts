import { expect, it } from 'vitest';
import {
	CartesianGridGraph,
	createPolyominoRooms,
	parsePolyominoBoard,
	outputFactories,
	Point,
	renderCartesianGrid,
	resolveGraphOutput,
} from '../lib/index.js';
import { z3 } from '../runtime/index.js';

it('partitions the original faces by edge connectivity, not label identity', () => {
	const board = parsePolyominoBoard('AAB\nABA\n\n..0\n[12]..');
	expect(board.givens).toEqual([
		{ coord: new Point(2, 0), value: 0 },
		{ coord: new Point(0, 1), value: 12 },
	]);
	const grid = new CartesianGridGraph(board);
	const { rooms, sameRoom, roomOf } = createPolyominoRooms(
		grid,
		board.polyominoGrid
	);
	const a = grid.getFace([1, 0]);
	const b = grid.getFace([0, 1]);
	expect(sameRoom(a, b)).toBe(true);
	expect(roomOf(a)).toBe(roomOf(b));
	expect(rooms).toContain(roomOf(a));
	expect(roomOf(a)).toHaveLength(3);
	expect(sameRoom(a, grid.getFace([2, 1]))).toBe(false);
	expect(rooms).toHaveLength(4);
});

it('draws boundaries on an otherwise borderless grid', async () => {
	const board = parsePolyominoBoard('AA\nAB\n\n..\n..');
	const grid = new CartesianGridGraph(board);
	const output = outputFactories.faceOnlyGrid(grid);
	createPolyominoRooms(grid, board.polyominoGrid, output);
	const context = new z3.Context<string>('room-output');
	const solver = new context.Solver();
	expect(await solver.check()).toBe('sat');
	const display = resolveGraphOutput(output, solver.model());
	expect(renderCartesianGrid(grid, display)).toBe('· ·\n  -\n·|·\n');
});
