import { expect, it } from 'vitest';
import type { GridInput } from '../catalog.js';
import { MinesweeperPuzzle } from '../puzzles/minesweeper.js';
import { NorinoriPuzzle } from '../puzzles/norinori.js';
import { SuguruPuzzle } from '../puzzles/suguru.js';
import { YinYangPuzzle } from '../puzzles/yin-yang.js';
import { SolverSession } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(MinesweeperPuzzle, [
	['zero and diagonal mine', '01.\n011'],
	['clues cannot be mines', '11'],
]);
describeSuiteFromTestData(SuguruPuzzle, [
	['diagonal conflict between rooms', 'AA\nBB\n\n12\n21'],
]);
describeSuiteFromTestData(YinYangPuzzle, [
	['monochrome block', 'BBW\nBBW'],
	['diagonal contact is not connectivity', 'BW\nWB'],
]);
describeSuiteFromTestData(NorinoriPuzzle, [['touching dominoes', 'AABB']]);

for (const { registration } of [
	MinesweeperPuzzle,
	SuguruPuzzle,
	YinYangPuzzle,
	NorinoriPuzzle,
]) {
	const inputs: readonly GridInput[] = registration.inputs;
	for (const { geometry, parser } of inputs) {
		it(`${registration.name} has a unique ${geometry} example`, async () => {
			const session = new SolverSession(parser.fromText(parser.example));
			expect((await session.nextSolution()).status).toBe('sat');
			expect((await session.nextSolution()).status).toBe('unsat');
		});
	}
}
