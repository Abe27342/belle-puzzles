import { expect, it } from 'vitest';
import {
	formatGridLayout,
	layoutCells,
	parseGridLayout,
} from '../lib/grid-layout.js';

it('keeps square coordinates and replaces only the selected token', () => {
	const layout = parseGridLayout(
		`. [12]
~ .`,
		'square',
		1
	);
	const cells = [...layoutCells(layout)];
	expect(cells.map((cell) => cell.address)).toEqual([
		{ x: 0, y: 0 },
		{ x: 1, y: 0 },
		{ x: 0, y: 1 },
		{ x: 1, y: 1 },
	]);
	const formatted = formatGridLayout(
		layout,
		new Map([[cells[3].tokens[0], '4']])
	);
	expect(
		[...layoutCells(parseGridLayout(formatted, 'square'))].map(
			(cell) => cell.tokens[0].value
		)
	).toEqual(['.', '12', '~', '4']);
});

it('shifts hex rows relative to the first slot, even when it is a hole', () => {
	const layout = parseGridLayout(
		`|A
<~B
<C
>DE`,
		'hexagonal'
	);
	expect([...layoutCells(layout)].map((cell) => cell.address)).toEqual([
		{ x: 0, y: 0 },
		{ x: 0, y: 1 },
		{ x: -2, y: 2 },
		{ x: -2, y: 3 },
		{ x: -1, y: 3 },
	]);
	expect(formatGridLayout(layout)).toBe(`  | A
 < ~ B
< C
 > D E`);
});

it('pairs triangle orientations across rows and slots left of the origin', () => {
	const layout = parseGridLayout(
		`*-*
~~.
.12`,
		'triangular'
	);
	expect([...layoutCells(layout)].map((cell) => cell.address)).toEqual([
		{ x: 1, y: 0, representative: { up: true } },
		{ x: -1, y: 1, representative: { up: false } },
		{ x: 0, y: 1, representative: { up: true } },
		{ x: 0, y: 1, representative: { up: false } },
	]);
	const flipped = parseGridLayout(
		`-*-
~~.
.12`,
		'triangular'
	);
	expect(
		[...layoutCells(flipped)].map((cell) => cell.address.representative?.up)
	).toEqual([false, true, false, true]);
});

it('preserves bracket spelling, shifts, source spans and layer correspondence', () => {
	const layout = parseGridLayout(
		'\r\n | [12] (~)\r\n > >>\r\n\r\n| . ~\r\n> {3} (2)',
		'hexagonal',
		2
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

it.each([
	['square', '..\n.', /Expected 2 slots/],
	['hexagonal', '|.\n..', /^line 2, column 1:/],
	['hexagonal', '|. ~\n\n|..', /^line 3, column 3: Expected a missing cell/],
	[
		'hexagonal',
		'|.\n>.\n\n|.\n  <.',
		/^line 5, column 3: Expected row marker ">"/,
	],
	['square', '..\n..\n\n ..', /^line 4, column 2: Expected 2 data rows/],
	['square', '.\n\n.\n.', /^line 4, column 1: Unexpected extra row/],
	['triangular', '-**\n...', /column 3/],
	['triangular', '-*\n.', /Expected 2 slots/],
	['triangular', '-*\n~[~]', /at least one cell/],
	['triangular', '-*\n. [12)', /at line 2, column 3$/],
	['triangular', '-*\r\n..\r\n \r\n\r\n-*\r\n. [12)', /at line 6, column 3$/],
	['triangular', '-*\n..\n\n*-\n..', /^line 4, column 1: Expected header/],
	['triangular', '  -*', /^line 1, column 3: Expected at least one data row/],
] as const)('rejects invalid %s layout %j', (type, text, message) => {
	expect(() => parseGridLayout(text, type)).toThrow(message);
});
