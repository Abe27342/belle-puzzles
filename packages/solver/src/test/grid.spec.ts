import { expect, expectTypeOf, it } from 'vitest';
import { gridCells, type GridDocument } from '../lib/grid/ast.js';
import { formatGrid } from '../lib/grid/formatter.js';
import { parseGrid } from '../lib/grid/parser.js';
import type { TriangleRepresentative } from '../lib/lattice-address.js';
import { ParseError } from '../lib/parsing/parse-error.js';

it('distinguishes original spans from lattice positions, including holes', () => {
	const source = '  * -\r\n  [1 2] ~\r\n\r\n *-\r\n . ~  ';
	const document: GridDocument = parseGrid(source, 'triangular', 2);
	const text = ({
		span: { start, end },
	}: {
		span: { start: number; end: number };
	}) => document.source.slice(start, end);
	const [first, second] = document.layers;
	expect(text(document)).toBe(source);
	expect(text(first)).toBe('* -\r\n  [1 2] ~');
	expect(first.header && text(first.header)).toBe('* -');
	expect(text(second.rows[0])).toBe('. ~');
	const [cell, hole] = first.rows[0].slots;
	expect(text(cell)).toBe('[1 2]');
	expect(cell).toMatchObject({ type: 'cell', value: '12' });
	expect(formatGrid(document)).toContain('[12]');
	expect(hole).toMatchObject({
		type: 'hole',
		address: { x: 0, y: 0, representative: { up: false } },
	});
	expect(second.rows[0].slots[1].address).toEqual(hole.address);
	expect([...gridCells(document)][0].slots.map(text)).toEqual(['[1 2]', '.']);
});

it('narrows addresses by geometry even when the selection is dynamic', () => {
	function check(document: GridDocument) {
		if (document.gridType === 'triangular') {
			expectTypeOf(
				document.layers[0].rows[0].slots[0].address.representative
			).toEqualTypeOf<TriangleRepresentative>();
			expectTypeOf(
				[...gridCells(document)][0].address.representative
			).toEqualTypeOf<TriangleRepresentative>();
		} else {
			expectTypeOf(
				document.layers[0].rows[0].slots[0].address.representative
			).toEqualTypeOf<undefined>();
		}
	}
	check(parseGrid('*\n.', 'triangular'));
	check(parseGrid('.', 'square'));
});

it('keeps square coordinates and replaces only the selected token', () => {
	const document = parseGrid(
		`. [12]
~ .`,
		'square',
		1
	);
	const cells = [...gridCells(document)];
	expect(cells.map((cell) => cell.address)).toEqual([
		{ x: 0, y: 0 },
		{ x: 1, y: 0 },
		{ x: 1, y: 1 },
	]);
	const formatted = formatGrid(document, new Map([[cells[2].slots[0], '4']]));
	expect(formatted).toBe(`. [12]
~  4`);
	expect(
		[...gridCells(parseGrid(formatted, 'square'))].map(
			(cell) => cell.slots[0].value
		)
	).toEqual(['.', '12', '4']);
});

it('sizes square columns across layers using the replacement spellings', () => {
	const document = parseGrid(
		`A.B
C.D

E[1 0]F
G.H`,
		'square',
		2
	);
	const [first] = gridCells(document);
	const formatted = formatGrid(
		document,
		new Map([[first.slots[0], '[123]']])
	);
	expect(formatted).toBe(`[123]  .   B
  C    .   D

  E   [10] F
  G    .   H`);
	expect(formatGrid(parseGrid(formatted, 'square', 2))).toBe(formatted);
});

it('aligns triangle headers and holes with their own columns', () => {
	const formatted = formatGrid(
		parseGrid(
			`*-*
A[12]B
C~D`,
			'triangular'
		)
	);
	expect(formatted).toBe(`*  -   *
A [12] B
C  ~   D`);
});

it('shifts hex rows relative to the first slot, even when it is a hole', () => {
	const document = parseGrid(
		`|A
<~B
<C
>DE`,
		'hexagonal'
	);
	expect([...gridCells(document)].map((cell) => cell.address)).toEqual([
		{ x: 0, y: 0 },
		{ x: 0, y: 1 },
		{ x: -2, y: 2 },
		{ x: -2, y: 3 },
		{ x: -1, y: 3 },
	]);
	expect(formatGrid(document)).toBe(`  | A
 < ~ B
< C
 > D E`);
});

it('pairs triangle orientations across rows and slots left of the origin', () => {
	const document = parseGrid(
		`*-*
~~.
.12`,
		'triangular'
	);
	expect([...gridCells(document)].map((cell) => cell.address)).toEqual([
		{ x: 1, y: 0, representative: { up: true } },
		{ x: -1, y: 1, representative: { up: false } },
		{ x: 0, y: 1, representative: { up: true } },
		{ x: 0, y: 1, representative: { up: false } },
	]);
	const flipped = parseGrid(
		`-*-
~~.
.12`,
		'triangular'
	);
	expect(
		[...gridCells(flipped)].map((cell) => cell.address.representative?.up)
	).toEqual([false, true, false, true]);
});

it('preserves bracket spelling, shifts, source spans and layer correspondence', () => {
	const document = parseGrid(
		'\r\n | [12] (~)\r\n > >>\r\n\r\n| . ~\r\n> {3} (2)',
		'hexagonal',
		2
	);
	const formatted = formatGrid(document);
	expect(formatted).toContain('[12]');
	expect(formatted).toContain('(~)');
	expect(formatted).toContain('{3}');
	expect([...gridCells(document)][0].slots[0].span).toEqual({
		start: 5,
		end: 9,
	});
	expect(document.layers[0].rows[0].shift).toEqual({
		type: 'shift',
		value: '|',
		span: { start: 3, end: 4 },
	});
	const roundTrip = parseGrid(formatted, 'hexagonal');
	expect(formatGrid(roundTrip)).toBe(formatted);
	expect(
		[...gridCells(roundTrip)].map((c) => c.slots.map((t) => t.value))
	).toEqual([
		['12', '.'],
		['>', '3'],
		['>', '2'],
	]);
});

it.each([
	['square', '..\n.', /Expected 2 slots/],
	['square', '~~\n~~', /at least one cell/],
	['square', '.~\n\n..', /^Line 3, column 2: Expected a missing cell/],
	['hexagonal', '|.\n..', /^Line 2, column 1:/],
	['hexagonal', '|. ~\n\n|..', /^Line 3, column 3: Expected a missing cell/],
	[
		'hexagonal',
		'|.\n>.\n\n|.\n  <.',
		/^Line 5, column 3: Expected row marker ">"/,
	],
	['square', '..\n..\n\n ..', /^Line 4, column 2: Expected 2 data rows/],
	['square', '.\n\n.\n.', /^Line 4, column 1: Unexpected extra row/],
	['triangular', '-**\n...', /column 3/],
	['triangular', '-*\n.', /Expected 2 slots/],
	['triangular', '-*\n~[~]', /at least one cell/],
	['triangular', '-*\n. [12)', /^Line 2, column 3: Invalid bracketed clue/],
	[
		'triangular',
		'-*\r\n..\r\n \r\n\r\n-*\r\n. [12)',
		/^Line 6, column 3: Invalid bracketed clue/,
	],
	['triangular', '-*\n..\n\n*-\n..', /^Line 4, column 1: Expected header/],
	['triangular', '  -*', /^Line 1, column 3: Expected at least one data row/],
] as const)('rejects invalid %s document %j', (type, text, message) => {
	expect(() => parseGrid(text, type)).toThrow(ParseError);
	expect(() => parseGrid(text, type)).toThrow(message);
});
