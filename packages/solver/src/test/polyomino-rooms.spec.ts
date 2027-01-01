import { expect, it } from 'vitest';
import {
	bindRoomBorders,
	materializeBoard,
	partitionRooms,
	parsePolyominoBoard,
	outputFactories,
	renderCartesianGrid,
	resolveGraphOutput,
} from '../lib/index.js';
import { parseGrid } from '../lib/grid/parser.js';
import { z3 } from '../runtime/index.js';

it('partitions the original faces by edge connectivity, not label identity', () => {
	const board = parsePolyominoBoard('AAB\nABA\n\n..0\n[12]..');
	const grid = board.board.graph;
	expect(board.givens.get(grid.getFace([2, 0]))).toBe(0);
	expect(board.givens.get(grid.getFace([0, 1]))).toBe(12);
	const { rooms, sameRoom, roomOf } = board.partition;
	const a = grid.getFace([1, 0]);
	const b = grid.getFace([0, 1]);
	expect(sameRoom(a, b)).toBe(true);
	expect(roomOf(a)).toBe(roomOf(b));
	expect(rooms).toContain(roomOf(a));
	expect(roomOf(a)).toHaveLength(3);
	expect(sameRoom(a, grid.getFace([2, 1]))).toBe(false);
	expect(rooms).toHaveLength(4);
});

it('keeps equal hex labels separated by holes in distinct rooms', () => {
	const board = materializeBoard(parseGrid('| A A ~ A B', 'hexagonal'));
	const partition = partitionRooms(
		board,
		(face) => board.cells.get(face)![0].value
	);
	const [a, b, c, d] = board.graph.faces();
	expect(partition.rooms).toEqual([[a, b], [c], [d]]);
	expect(partition.roomOf(b)).toBe(partition.roomOf(a));
	expect(() =>
		partition.roomOf(board.graph.getFace({ x: 2, y: 0 }))
	).toThrow();
});

it('connects opposite triangle orientations by edges, not shared corners', () => {
	const board = materializeBoard(
		parseGrid(
			`*-*-
AABA`,
			'triangular'
		)
	);
	const { rooms } = partitionRooms(
		board,
		(face) => board.cells.get(face)![0].value
	);
	const [a, b, c, d] = board.graph.faces();
	expect(rooms).toEqual([[a, b], [c], [d]]);
});

it('draws boundaries on an otherwise borderless grid', async () => {
	const { board, partition } = parsePolyominoBoard('AA\nAB\n\n..\n..');
	const grid = board.graph;
	const output = outputFactories.faceOnlyGrid(grid);
	bindRoomBorders(grid, partition, output);
	const context = new z3.Context<string>('room-output');
	const solver = new context.Solver();
	expect(await solver.check()).toBe('sat');
	const display = resolveGraphOutput(output, solver.model());
	expect(renderCartesianGrid(grid, display)).toBe('· ·\n  -\n·|·\n');
});
