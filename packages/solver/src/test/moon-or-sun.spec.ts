import { expect, it } from 'vitest';
import {
	DualGraph,
	RoomGraph,
	type CartesianGraphTypes,
	MoonOrSunPuzzle,
} from '../index.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(MoonOrSunPuzzle);

it('groups crossings by neighboring room, not label, and omits holes', () => {
	const puzzle = MoonOrSunPuzzle.fromText('ABA~A\nABA~A\n\nMSM~S\n...~.');
	const dual = new DualGraph<CartesianGraphTypes>(puzzle.grid);
	const graph = new RoomGraph<'square'>(puzzle.partition, dual);
	const [left, middle, right, isolated] = puzzle.partition.rooms;
	expect([...graph.vertices()]).toEqual(puzzle.partition.rooms);
	expect([...graph.neighbors(middle)]).toEqual([left, right]);
	expect([...graph.neighbors(isolated)]).toEqual([]);
	expect([...graph.edges()].map((edge) => edge.crossings.length)).toEqual([
		2, 2,
	]);
	const [edge] = graph.incidentEdges(left);
	expect([...graph.incidentEdges(middle)]).toContain(edge);
	expect(edge.crossings).toContain(
		dual.getEdge(puzzle.grid.getFace([0, 0]).namedEdges.right)
	);
});

it('allows both crossings through the same shared boundary', async () => {
	const result = await solve(MoonOrSunPuzzle.fromText('AB\nAB\n\nms\nMS'));
	expect.assert(result.status === 'sat');
	expect(result.output).toBe('M-S\n| |\nM-S\n');
});

it('allows equal choices across an unused boundary', async () => {
	// The outer six cells alternate; the center vertical edge is not used.
	const result = await solve(
		MoonOrSunPuzzle.fromText('ABC\nADC\n\nMSM\n.S.')
	);
	expect(result.status).toBe('sat');
});

it.each([
	['same symbol across a crossing', 'AB\nAB\n\nMM\n..'],
	['both symbols in one room', 'AB\nAB\n\nMS\nS.'],
	['no symbol in a room', 'AB\nAB\n\nM.\n..'],
	['four crossings of one boundary', 'AA\nAB\nAA\nAB\n\nMM\nMS\nMM\nMS'],
	['disconnected cycles', 'AB~CD\nAB~CD\n\nMS~MS\n..~..'],
])('rejects %s', async (_, text) => {
	expect((await solve(MoonOrSunPuzzle.fromText(text))).status).toBe('unsat');
});

it('locates malformed symbols in the clue layer', () => {
	expect(() => MoonOrSunPuzzle.fromText('AB\n\nMX')).toThrow(
		/Line 3, column 2: Expected M, S or \./
	);
});
