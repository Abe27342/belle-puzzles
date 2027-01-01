import { expect, it, vi } from 'vitest';
import {
	CartesianGridPuzzle,
	PreviewPuzzle,
	isPuzzleType,
	puzzleTypes,
	puzzleInput,
	registerGridPuzzle,
	registerPuzzle,
	SudokuPuzzle,
} from '../index.js';

vi.mock('z3-solver', () => {
	throw new Error('Importing the puzzle catalog must not load Z3.');
});

it('imports and parses all registered examples without loading the Z3 runtime', () => {
	expect(Object.keys(puzzleTypes).length).toBeGreaterThan(0);
	expect(puzzleTypes.Sudoku).toBeDefined();
	for (const [type, definition] of Object.entries(puzzleTypes)) {
		expect(isPuzzleType(type)).toBe(true);
		expect(definition.name).not.toBe('');
		expect(definition.inputs.length).toBeGreaterThan(0);
		for (const { geometry, parser, instructions } of definition.inputs) {
			expect(instructions).not.toBe('');
			const puzzle = parser.fromText(parser.example);
			expect(puzzle.build).toBeTypeOf('function');
			if (puzzle instanceof CartesianGridPuzzle) {
				expect(puzzle.grid.faceWidth).toBeGreaterThan(2);
				expect(puzzle.grid.faceHeight).toBeGreaterThan(2);
			}
			if (geometry) {
				const preview = parser.preview(parser.example);
				if (puzzle instanceof PreviewPuzzle) {
					expect(preview).toEqual(puzzle.preview());
				}
				expect(
					preview.marks.every((mark) => mark.layer === 'given')
				).toBe(true);
				if (parser.format) {
					expect(
						parser.preview(parser.format(parser.example))
					).toEqual(preview);
				}
			}
		}
	}
	expect(isPuzzleType('missing')).toBe(false);
	expect(isPuzzleType('toString')).toBe(false);
});

it('previews a triangle-only parser without a square fallback', () => {
	const name = 'Triangle input test';
	registerGridPuzzle({
		name,
		instructions: 'Enter triangles.',
		grids: { triangular: { example: '*-\n..' } },
		parser: {
			fromGrid(document) {
				const first = document.layers[0].rows[0].slots[0];
				expect(first.address.representative.up).toBe(true);
				return {
					preview: () => ({
						type: 'triangular' as const,
						cells: [],
						marks: [],
					}),
					build(): never {
						throw new Error('Parsing must not build a model.');
					},
				};
			},
		},
	});
	const definition = puzzleTypes[name];
	const { parser, geometry } = puzzleInput(definition);
	expect.assert(geometry === 'triangular');
	expect(parser.preview(parser.example).type).toBe('triangular');
	expect(parser.format?.(parser.example)).toBe('* -\n. .');
	expect(parser.fromText(parser.example).build).toBeTypeOf('function');
	expect(() => puzzleInput(definition, 'square')).toThrow(
		/does not support square/
	);
});

it('rejects duplicate puzzle registrations without replacing the parser', () => {
	const sudoku = puzzleTypes.Sudoku;
	expect(() =>
		registerPuzzle({
			name: sudoku.name,
			instructions: '',
			parser: SudokuPuzzle,
		})
	).toThrow('Puzzle type "Sudoku" is already registered.');
	expect(puzzleTypes.Sudoku).toBe(sudoku);
});

it('accepts a new puzzle registration without a central catalog edit', () => {
	registerPuzzle({
		name: 'Catalog test',
		instructions: 'Use Sudoku text.',
		parser: SudokuPuzzle,
	});
	expect(isPuzzleType('Catalog test')).toBe(true);
	expect(puzzleInput(puzzleTypes['Catalog test']).parser).toBe(SudokuPuzzle);
	expect(Object.isFrozen(puzzleTypes['Catalog test'])).toBe(true);
});
