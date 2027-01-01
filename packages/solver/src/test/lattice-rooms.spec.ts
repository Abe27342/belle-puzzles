import { expect, it } from 'vitest';
import { puzzleInput, puzzleTypes } from '../index.js';
import { solve } from '../runtime/index.js';

it.each([
	['hexagonal', '| A A B B', '| 2 1 2 1', 'unsat'],
	['hexagonal', '| A A B B', '| 2 1 1 2', 'unsat'],
	['triangular', '*-*-*\nA A B B B', '*-*-*\n2 1 3 2 1', 'sat'],
	['triangular', '*-*-*\nA A B B B', '*-*-*\n2 1 2 3 1', 'unsat'],
	['hexagonal', '| A A ~ A A', '| 2 1 ~ 1 2', 'sat'],
] as const)(
	'Ripple Effect checks intervening cells on %s: %s with %s',
	async (geometry, labels, values, status) => {
		const { parser } = puzzleInput(puzzleTypes['Ripple Effect'], geometry);
		const result = await solve(parser.fromText(`${labels}\n\n${values}`));
		expect(result.status).toBe(status);
	}
);

it.each([
	['hexagonal', '| A B C', '| 0 0 0', 'unsat'],
	['hexagonal', '| A B C', '| 1 0 0', 'sat'],
	['triangular', '*-*\nA B C', '*-*\n0 0 0', 'unsat'],
	['triangular', '*-*\nA A B', '*-*\n0 . 0', 'sat'],
	// The top row leaves and re-enters the same connected room.
	['hexagonal', '| A B A\n> A A A', '| 0 0 .\n> . . .', 'unsat'],
] as const)(
	'Heyawake counts border crossings on %s: %s with %s',
	async (geometry, labels, values, status) => {
		const { parser } = puzzleInput(puzzleTypes.Heyawake, geometry);
		expect(
			(await solve(parser.fromText(`${labels}\n\n${values}`))).status
		).toBe(status);
	}
);

it('checks counts per connected room at the second-layer source position', () => {
	const { parser } = puzzleInput(puzzleTypes.Heyawake, 'hexagonal');
	expect(() => parser.fromText('| A A\n\n| 1 0')).toThrow(
		/Line 3, column 5: Multiple clues/
	);
	expect(() => parser.fromText('| A ~ A\n\n| 1 ~ 0')).not.toThrow();
});
