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
		| { registration: PuzzleRegistration }
	),
	additionalCases: [name: string, input: string][] = []
) {
	describe(`${puzzleClass.name} solver`, () => {
		const { inputs, diagrams } =
			'registration' in puzzleClass
				? puzzleClass.registration
				: {
						inputs: [{ parser: puzzleClass, geometry: undefined }],
						diagrams: true,
				  };
		for (const { geometry, parser } of inputs) {
			testInput(geometry ? `example (${geometry})` : 'example', parser);
		}
		for (const [name, input] of additionalCases) {
			testInput(name, inputs[0].parser, input);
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
					if (parser.preview && result.status === 'sat') {
						expect.assert(result.scene);
						expect(parser.preview(input)).toEqual({
							...result.scene,
							marks: result.scene.marks.filter(
								(mark) => mark.layer === 'given'
							),
						});
					}
					if (testData === undefined) {
						expect(result.status).toBe('sat');
						if (diagrams) {
							expect(
								result.status === 'sat' &&
									result.scene?.marks.length
							).toBeGreaterThan(0);
						}
					}
					expectGridSnapshot(
						result.status === 'sat' ? result.output : result.status
					);
				}
			);
		}
	});
}
