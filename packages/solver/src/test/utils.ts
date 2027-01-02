import { describe, expect, it } from 'vitest';
import type { GridParser, GridInput } from '../catalog.js';
import { ParseError } from '../lib/parsing/parse-error.js';
import { SolverSession, solve } from '../runtime/index.js';
import type { SceneMark } from '../lib/scene/scene.js';

type PuzzleClass = { name: string } & (
	| GridParser
	| { registration: { inputs: readonly GridInput[] } }
);

function exampleInputs(puzzleClass: PuzzleClass) {
	return 'registration' in puzzleClass
		? puzzleClass.registration.inputs
		: [{ parser: puzzleClass, geometry: undefined }];
}

export function testUniqueExamples(
	puzzleClass: PuzzleClass,
	shadeClue?: SceneMark['kind']
) {
	for (const { geometry, parser } of exampleInputs(puzzleClass)) {
		const name = geometry
			? `${puzzleClass.name} (${geometry})`
			: puzzleClass.name;
		it(`${name} has a unique example`, { timeout: 60000 }, async () => {
			const session = new SolverSession(parser.fromText(parser.example));
			const first = await session.nextSolution();
			expect.assert(first.status === 'sat');
			if (shadeClue) {
				const preview = parser.preview(parser.example);
				expect(
					preview.marks.some((mark) => mark.kind === shadeClue)
				).toBe(true);
				expect(
					preview.marks.every((mark) => mark.layer === 'given')
				).toBe(true);
				expect(
					first.scene?.marks.some(
						(mark) =>
							mark.kind === 'shade' && mark.layer === 'answer'
					)
				).toBe(true);
			}
			expect((await session.nextSolution()).status).toBe('unsat');
		});
	}
}

export function testInventoryErrors(
	parser: GridParser,
	cases: [header: string, grid: string, token: string, reason: string][]
) {
	it.each(cases)(
		'locates invalid inventory entries: %s',
		(header, grid, token, reason) => {
			const source = `\r\n  ${header}\r\n${grid}`;
			const start = source.indexOf(token);
			const parse = () => parser.fromText(source);
			expect(parse).toThrow(ParseError);
			expect(parse).toThrow(
				expect.objectContaining({
					start,
					end: start + token.length,
					reason: expect.stringContaining(reason),
				})
			);
		}
	);
}

function expectGridSnapshot(text: string) {
	const content = text.replace(/\r\n?/g, '\n').replace(/^\s*\n|\n\s*$/g, '');
	expect(`\n${content}\n`).toMatchSnapshot();
}

export function describeSuiteFromTestData(
	puzzleClass: PuzzleClass,
	additionalCases: [name: string, input: string][] = []
) {
	describe(`${puzzleClass.name} solver`, () => {
		const inputs = exampleInputs(puzzleClass);
		for (const { geometry, parser } of inputs) {
			testInput(geometry ? `example (${geometry})` : 'example', parser);
		}
		for (const [name, input] of additionalCases) {
			testInput(name, inputs[0].parser, input);
		}

		function testInput(
			name: string,
			parser: GridParser,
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
					if (result.status === 'sat') {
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
