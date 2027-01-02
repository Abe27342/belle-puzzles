import { expect, it } from 'vitest';
import { DominosaPuzzle } from '../puzzles/dominosa.js';
import { SolverSession, solve } from '../runtime/index.js';
import {
	describeSuiteFromTestData,
	testUniqueExamples,
	testInventoryErrors,
} from './utils.js';

describeSuiteFromTestData(DominosaPuzzle);

testUniqueExamples(DominosaPuzzle);

it('distinguishes different domino borders but not swapped copies', async () => {
	const session = new SolverSession(
		DominosaPuzzle.fromText('Dominoes: 1-0 0-1\n01\n10')
	);
	for (const status of ['sat', 'sat', 'unsat']) {
		expect((await session.nextSolution()).status).toBe(status);
	}
});

it('requires exactly the listed pairs', async () => {
	expect(
		(await solve(DominosaPuzzle.fromText('Dominoes: 0-0 1-1\n0101'))).status
	).toBe('unsat');
});

testInventoryErrors(DominosaPuzzle, [
	['Dominoes: 0-1 1-x', '0111', '1-x', 'Invalid domino'],
]);

it('retains original line numbers for grid errors after the inventory', () => {
	expect(() => DominosaPuzzle.fromText('\r\n Dominoes: 0-1\r\n0~')).toThrow(
		/Line 3, column 2:/
	);
});
