import { expect, it } from 'vitest';
import { CellBoard } from '../lib/graph/cell-board.js';
import { createCellScene } from '../lib/scene/cell-scene.js';
import {
	formatGridLayout,
	layoutCells,
	parseGridLayout,
} from '../lib/grid-layout.js';

it('uses relative hex shifts including leading holes, sharing edges and corners', () => {
	const layout = parseGridLayout(
		`|.2.
<...3
<1....
>.4..
>..2`,
		'hexagonal'
	);
	const board = new CellBoard(layout);
	expect([...board.faces()]).toHaveLength(19);
	expect([...board.adjacency.edges()]).toHaveLength(42);
	expect([...board.vertices()]).toHaveLength(54);
	expect([...board.edges()]).toHaveLength(72);
	const center = [...board.faces()][9];
	expect(center.neighbors().map((cell) => cell.address)).toEqual([
		{ x: 1, y: 1 },
		{ x: 1, y: 2 },
		{ x: 0, y: 3 },
		{ x: -1, y: 3 },
		{ x: -1, y: 2 },
		{ x: 0, y: 1 },
	]);
	const shifted = parseGridLayout('|A\n<~B\n<C', 'hexagonal');
	expect([...layoutCells(shifted)].map((c) => c.address.x)).toEqual([
		0, 0, -2,
	]);
});

it('distinguishes both representatives at the same lattice coordinates, including on borders', () => {
	const board = new CellBoard(
		parseGridLayout(
			`*-*
~~.
~12`,
			'triangular'
		)
	);
	const [top, left, right] = board.faces();
	expect(left.node).not.toBe(right.node);
	expect(top.neighbors()).toEqual([right]);
	const up = { x: 0, y: 1, representative: { up: true } };
	const down = { x: 0, y: 1, representative: { up: false } };
	const scene = createCellScene(
		board,
		(cell) =>
			cell === top
				? undefined
				: {
						layer: 'given',
						tile: {
							kind: 'number',
							value: Number(cell.tokens[0].value),
						},
				  },
		(a) => (a === top ? undefined : 'answer')
	);
	expect(scene).toEqual({
		type: 'triangular',
		cells: [{ x: 1, y: 0, representative: { up: true } }, up, down],
		marks: [
			{ kind: 'number', layer: 'given', value: 1, at: up },
			{ kind: 'number', layer: 'given', value: 2, at: down },
			{ kind: 'cell-border', layer: 'answer', from: up, to: down },
		],
	});
});

it('preserves bracket spelling, shifts, source spans and layer correspondence', () => {
	const layout = parseGridLayout(
		'\r\n | [12] (~)\r\n > >>\r\n\r\n| . ~\r\n> {3} (2)',
		'hexagonal'
	);
	const formatted = formatGridLayout(layout);
	expect(formatted).toContain('[12]');
	expect(formatted).toContain('(~)');
	expect(formatted).toContain('{3}');
	expect([...layoutCells(layout)][0].tokens[0]).toMatchObject({
		line: 2,
		column: 4,
		endColumn: 8,
	});
	const roundTrip = parseGridLayout(formatted, 'hexagonal');
	expect(formatGridLayout(roundTrip)).toBe(formatted);
	expect(
		[...layoutCells(roundTrip)].map((c) => c.tokens.map((t) => t.value))
	).toEqual([
		['12', '.'],
		['>', '3'],
		['>', '2'],
	]);
});

it('flips triangular adjacency with the header without changing slot positions', () => {
	const graph = (header: string) =>
		new CellBoard(parseGridLayout(`${header}\n~.~\n...`, 'triangular'));
	const [top, left, middle] = graph('-*-').faces();
	expect(top.neighbors()).toEqual([middle]);
	expect(left.neighbors()).toEqual([middle]);
	expect([...graph('*-*').faces()][0].neighbors()).toEqual([]);
});

it.each([
	['hexagonal', '|.\n..', /line 2, column 1/],
	['hexagonal', '|. ~\n\n|..', /Layer 2, line 3, column 3/],
	['hexagonal', '|.\n>.\n\n|.\n<.', /match layer 1/],
	['triangular', '-**\n...', /column 3/],
	['triangular', '-*\n.', /Expected 2 slots/],
	['triangular', '-*\n~[~]', /at least one cell/],
	['triangular', '-*\n. [12)', /line 2, column 3/],
] as const)('rejects invalid %s layout %j', (type, text, message) => {
	expect(() => parseGridLayout(text, type)).toThrow(message);
});
