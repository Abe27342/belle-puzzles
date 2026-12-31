import { describe, expect, it } from 'vitest';
import type { PuzzleParser, PuzzleRegistration } from '../catalog.js';
import { solve } from '../runtime/index.js';

function expectGridSnapshot(text: string) {
	const content = text.replace(/\r\n?/g, '\n').replace(/^\s*\n|\n\s*$/g, '');
	expect(`\n${content}\n`).toMatchSnapshot();
}

export function describeSuiteFromTestData(
	puzzleClass: { name: string } & (
		| PuzzleParser
		| { registration: Extract<PuzzleRegistration, { gridFormat: 'grid' }> }
	),
	additionalCases: [name: string, input: string][] = []
) {
	describe(`${puzzleClass.name} solver`, () => {
		const registration =
			'registration' in puzzleClass
				? puzzleClass.registration
				: { parser: puzzleClass };
		if ('grids' in registration) {
			for (const { type, parser } of registration.grids) {
				testInput(`example (${type})`, parser);
			}
		} else {
			testInput('example', registration.parser);
		}
		for (const [name, input] of additionalCases) {
			testInput(name, registration.parser, input);
		}

		function testInput(
			name: string,
			parser: PuzzleParser,
			testData?: string
		) {
			it(
				`should solve for input: ${name}`,
				{ timeout: 60000 },
				async () => {
					const input = testData ?? parser.example;
					const puzzle = parser.fromText(input);
					expectGridSnapshot(input);
					const result = await solve(puzzle);
					if (testData === undefined) {
						expect(result.status).toBe('sat');
						expect(
							result.status === 'sat' &&
								result.scene?.marks.length
						).toBeGreaterThan(0);
					}
					expectGridSnapshot(
						result.status === 'sat' ? result.output : result.status
					);
				}
			);
		}
	});
}
