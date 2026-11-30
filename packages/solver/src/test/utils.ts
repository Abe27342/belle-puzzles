import { describe, expect, it } from 'vitest';
import type { PuzzleParser } from '../catalog.js';
import { renderCartesianGrid } from '../lib/cartesian-grid-puzzle.js';
import { solve } from '../runtime/index.js';

function expectGridSnapshot(text: string) {
	const content = text.replace(/\r\n?/g, '\n').replace(/^\s*\n|\n\s*$/g, '');
	expect(`\n${content}\n`).toMatchSnapshot();
}

export function describeSuiteFromTestData(
	puzzleClass: PuzzleParser & { name: string },
	additionalCases: [name: string, input: string][] = []
) {
	describe(`${puzzleClass.name} solver`, () => {
		const testCases = [
			['example', puzzleClass.example],
			...additionalCases,
		];
		for (const [name, input] of testCases) {
			it(
				`should solve for input: ${name}`,
				{ timeout: 60000 },
				async () => {
					const puzzle = puzzleClass.fromText(input);
					expectGridSnapshot(input);
					const result = await solve(puzzle);
					if (name === 'example') {
						expect(result.status).toBe('sat');
						expect(
							result.status === 'sat' &&
								result.scene?.marks.length
						).toBeGreaterThan(0);
					}
					const solutionString =
						result.status === 'sat'
							? renderCartesianGrid(puzzle.grid, result.output)
							: result.status;
					expectGridSnapshot(solutionString);
				}
			);
		}
	});
}
