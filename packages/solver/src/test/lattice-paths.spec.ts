import { expect, it } from 'vitest';
import { puzzleInput, puzzleTypes } from '../catalog.js';
import '../index.js';
import { solve } from '../runtime/index.js';

it.each([
	['hexagonal', '| ~ 6', 6],
	['triangular', '* -\n~ 3', 3],
] as const)(
	'Slitherlink can follow every boundary side on a %s board',
	async (geometry, input, count) => {
		const { parser } = puzzleInput(puzzleTypes.Slitherlink, geometry);
		const result = await solve(parser.fromText(input));
		expect.assert(
			result.status === 'sat' && result.scene?.type === geometry
		);
		const sides = result.scene.marks.filter(
			(mark) => mark.kind === 'cell-side'
		);
		expect(sides.map((mark) => mark.side).sort()).toEqual(
			Array.from({ length: count }, (_, i) => i)
		);
		expect(result.output).toContain('~');
		expect(result.output.match(/\+/g)).toHaveLength(count);
		expect(result.output).toContain(String(count));
		expect(() =>
			parser.fromText(input.replace(String(count), String(count + 1)))
		).toThrow(`must be 0-${count}`);
	}
);

it.each([
	['square', '[123456] [123456]'],
	['hexagonal', '| [123456] [123456]'],
] as const)(
	'leaves a visible link between wide %s Numberlink clues',
	async (geometry, input) => {
		const { parser } = puzzleInput(puzzleTypes.Numberlink, geometry);
		const result = await solve(parser.fromText(input));
		expect.assert(result.status === 'sat');
		expect(result.output.trim()).toMatch(/^123456-+123456$/);
	}
);

it('draws a triangular path through the alternating cell centers', async () => {
	const { parser } = puzzleInput(puzzleTypes.Numberlink, 'triangular');
	const result = await solve(parser.fromText('* - *\n1 . 1'));
	expect.assert(result.status === 'sat');
	expect(result.output).toBe('  .\n / \\\n1   1');
});

it.each([
	['Slitherlink', 'hexagonal', '| 6 ~ 6'],
	['Slitherlink', 'triangular', '* - * -\n3 ~ ~ 3'],
	['Numberlink', 'hexagonal', '| 1 ~ 1'],
	['Numberlink', 'triangular', '* - *\n1 ~ 1'],
	// A pair joined by a single link cannot leave the other three hexes in a cycle.
	['Numberlink', 'hexagonal', '| 1 1 . .\n> ~ ~ .'],
] as const)(
	'%s rejects disconnected paths on %s: %s',
	async (name, geometry, input) => {
		const { parser } = puzzleInput(puzzleTypes[name], geometry);
		expect((await solve(parser.fromText(input))).status).toBe('unsat');
	}
);

it.each(['hexagonal', 'triangular'] as const)(
	'draws the %s Country Road loop across the room borders',
	async (geometry) => {
		const { parser } = puzzleInput(puzzleTypes['Country Road'], geometry);
		const result = await solve(parser.fromText(parser.example));
		expect.assert(
			result.status === 'sat' && result.scene?.type === geometry
		);
		const { marks, cells } = result.scene;
		expect(result.output).not.toContain(':');
		expect(result.output).not.toMatch(/[ \t]$/m);
		expect(marks.filter((mark) => mark.kind === 'cell-path')).toHaveLength(
			cells.length
		);
		expect(
			marks.filter((mark) => mark.kind === 'cell-border')
		).toHaveLength(3);
		expect(
			marks.filter((mark) => mark.kind === 'corner-number')
		).toHaveLength(3);
	}
);

it('locates invalid clues on the corresponding layer', () => {
	const rooms = puzzleInput(puzzleTypes['Country Road'], 'hexagonal').parser;
	expect(() => rooms.fromText('| A A\n\n| 1 2')).toThrow(
		/Line 3, column 5: Multiple clues/
	);
	expect(() => rooms.fromText('| A ~\n\n| 1 .')).toThrow(
		/Line 3, column 5: Expected a missing cell/
	);
	const pairs = puzzleInput(puzzleTypes.Numberlink, 'triangular').parser;
	expect(() => pairs.fromText('* - *\n. 1 .')).toThrow(
		/Line 2, column 3: .*exactly twice/
	);
});
