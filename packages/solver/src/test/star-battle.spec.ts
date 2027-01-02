import { expect, it } from 'vitest';
import { StarBattlePuzzle } from '../puzzles/star-battle.js';
import { SolverSession } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(StarBattlePuzzle, [
	['one star by default', 'CCCCC\nBECCC\nBEECC\nBAACA\nDDAAA'],
	['diagonal contact', 'AA\nBB'],
]);

it('has a unique two-star solution with only borders given', async () => {
	const puzzle = StarBattlePuzzle.fromText(StarBattlePuzzle.example);
	expect(puzzle.preview().marks.every((mark) => mark.kind === 'border')).toBe(
		true
	);
	const session = new SolverSession(puzzle);
	const result = await session.nextSolution();
	expect.assert(result.status === 'sat');
	expect(
		result.scene?.marks.filter((mark) => mark.layer === 'answer')
	).toHaveLength(16);
	expect((await session.nextSolution()).status).toBe('unsat');
});

it('rejects an invalid count or region layout', () => {
	expect(() => StarBattlePuzzle.fromText('0\n\nA')).toThrow(/positive/);
	expect(() => StarBattlePuzzle.fromText('AA\nAA')).toThrow(/rooms/);
});
