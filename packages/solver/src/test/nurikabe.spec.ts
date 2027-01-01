import { expect, it } from 'vitest';
import { puzzleInput } from '../catalog.js';
import { NurikabePuzzle } from '../puzzles/nurikabe.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(NurikabePuzzle);

it.each([
	['square', '1..\n...'],
	[
		'hexagonal',
		`| 1 .
 > . .`,
	],
	[
		'triangular',
		`- * - *
1 . . .
. . . .`,
	],
] as const)('rejects sea surrounding a %s grid vertex', async (type, text) => {
	const { parser } = puzzleInput(NurikabePuzzle.registration, type);
	expect((await solve(parser.fromText(text))).status).toBe('unsat');
});

it('allows a broken square pool but cannot connect sea through a hole', async () => {
	const { parser } = puzzleInput(NurikabePuzzle.registration, 'square');
	const result = await solve(parser.fromText('1..\n..~'));
	expect.assert(result.status === 'sat');
	expect(result.output.trim()).toBe('1##\n##~');
	expect((await solve(parser.fromText('1.~.'))).status).toBe('unsat');
});

it('allows sea where a missing triangle breaks the ring', async () => {
	const { parser } = puzzleInput(NurikabePuzzle.registration, 'triangular');
	const puzzle = parser.fromText(`- * - *
1 . . ~
. . . .`);
	expect((await solve(puzzle)).status).toBe('sat');
});
