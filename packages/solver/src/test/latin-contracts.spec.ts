import { expect, it } from 'vitest';
import { FutoshikiPuzzle } from '../puzzles/futoshiki.js';
import { LatinSquarePuzzle } from '../puzzles/latin-square.js';
import { MainarizumuPuzzle } from '../puzzles/mainarizumu.js';
import { SudokuPuzzle } from '../puzzles/sudoku.js';
import { solve } from '../runtime/index.js';

it('adds block distinctness only for Sudoku', async () => {
	const cyclic = Array.from({ length: 9 }, (_, i) =>
		'12345678912345678'.slice(i, i + 9)
	).join('\n');
	expect((await solve(LatinSquarePuzzle.fromText(cyclic))).status).toBe(
		'sat'
	);
	expect((await solve(SudokuPuzzle.fromText(cyclic))).status).toBe('unsat');
});

const signs = '.-.-.\n|#<#|\n.^.v.\n|#>#|\n.-.-.';

for (const Puzzle of [FutoshikiPuzzle, MainarizumuPuzzle]) {
	it(`${Puzzle.name} points all four signs at the smaller cell`, async () => {
		const puzzle = Puzzle.fromText(signs);
		const result = await solve(puzzle);
		if (result.status !== 'sat') {
			throw new Error('Expected consistent inequalities');
		}
		expect(result.solution.get(puzzle.grid.getFace([0, 0]))).toBe(1);
		for (const [sign, opposite] of ['<>', '><', '^v', 'v^']) {
			expect(
				(await solve(Puzzle.fromText(signs.replace(sign, opposite))))
					.status
			).toBe('unsat');
		}
	});
}

it('distinguishes numeric cell givens from circled edge differences', async () => {
	const cell = signs.replace('#', '2');
	const edge = signs.replace('<', '1');
	expect((await solve(FutoshikiPuzzle.fromText(cell))).status).toBe('unsat');
	expect(() => FutoshikiPuzzle.fromText(edge)).toThrow(/inequality/);
	expect(() => MainarizumuPuzzle.fromText(cell)).toThrow(/internal edge/);
	expect(MainarizumuPuzzle.fromText(edge).preview().marks).toContainEqual(
		expect.objectContaining({ kind: 'circle', value: 1 })
	);
});
