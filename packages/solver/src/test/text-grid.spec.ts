import { describe, expect, it, vi } from 'vitest';
import { Point } from '../lib/graph/point.js';
import {
	isEmptyGridCharacter,
	parseDirection,
	parseNumber,
	parsePearlColor,
	parseDoubledResolutionGrid,
	parseTextGrids,
	parseFaceClues,
	parseVertexClues,
} from '../lib/text-grid.js';

describe('grid character parsing', () => {
	const coord = new Point(2, 3);

	it.each(['.'])('recognizes the empty placeholder %j', (value) => {
		expect(isEmptyGridCharacter(value)).toBe(true);
	});

	it.each(['0', 'B', '#', '?', '', ' ', '\t', '\n', '\r', '  '])(
		'does not treat %j as an empty character',
		(value) => {
			expect(isEmptyGridCharacter(value)).toBe(false);
		}
	);

	it.each(Array.from({ length: 10 }, (_, digit) => digit))(
		'parses digit %i',
		(digit) => {
			expect(parseNumber(String(digit), coord)).toBe(digit);
		}
	);

	it.each([
		'.',
		' ',
		'A',
		'a',
		'z',
		'',
		'1x',
		'-1',
		'1.0',
		'9007199254740992',
	])('rejects invalid number %j with its coordinate', (value) => {
		expect(() => parseNumber(value, coord)).toThrow(
			'Invalid number at 2,3'
		);
	});

	it('parses multi-digit decimal clues', () => {
		expect(parseNumber('123', coord)).toBe(123);
		expect(parseNumber('10', coord)).toBe(10);
	});

	it.each([
		['N', 'N'],
		['U', 'N'],
		['E', 'E'],
		['R', 'E'],
		['W', 'W'],
		['L', 'W'],
		['S', 'S'],
		['D', 'S'],
	])('parses direction %s as %s', (value, heading) => {
		expect(parseDirection(value, coord)).toBe(heading);
	});

	it.each(['.', ' ', '?', '1', '', 'NE', 'n', 'u'])(
		'rejects invalid direction %j with its coordinate',
		(value) => {
			expect(() => parseDirection(value, coord)).toThrow(
				'Invalid direction at 2,3'
			);
		}
	);

	it.each([
		['B', 'black'],
		['b', 'black'],
		['W', 'white'],
		['w', 'white'],
	])('parses pearl color %s', (value, color) => {
		expect(parsePearlColor(value, coord)).toBe(color);
	});

	it.each(['.', ' ', '?', '1', '', 'BW'])(
		'rejects invalid pearl color %j with its coordinate',
		(value) => {
			expect(() => parsePearlColor(value, coord)).toThrow(
				'Invalid pearl color at 2,3'
			);
		}
	);
});

describe('clue grids', () => {
	it('collects face clues in row-major order, even when the decoded value is zero or undefined', () => {
		const { board, givens } = parseFaceClues(
			'.[12]#\n0..',
			([token], coord) =>
				token === '#' ? undefined : parseNumber(token, coord)
		);
		expect(board.graph).toMatchObject({ faceWidth: 3, faceHeight: 2 });
		expect([...givens.values()]).toEqual([12, undefined, 0]);
		const [first, second, third] = givens.keys();
		expect(first).toBe(board.graph.getFace([1, 0]));
		expect(second).toBe(board.graph.getFace([2, 0]));
		expect(third).toBe(board.graph.getFace([0, 1]));
	});

	it('decodes aligned layers once per face, including clues only in the second layer', () => {
		const { board, givens } = parseFaceClues(
			'.W.\n...\n\n.[10].\n.2.',
			(values) => values,
			{ gridCount: 2 }
		);
		expect(givens.size).toBe(2);
		expect(givens.get(board.graph.getFace([1, 0]))).toEqual(['W', '10']);
		expect(givens.get(board.graph.getFace([1, 1]))).toEqual(['.', '2']);
	});

	it('returns vertex dimensions and passes all aligned layers to the decoder', () => {
		expect(
			parseVertexClues('.W.\n...\n\n.[10].\n.2.', (values) => values, {
				gridCount: 2,
			})
		).toEqual({
			vertexWidth: 3,
			vertexHeight: 2,
			givens: [
				{ coord: [1, 0], value: ['W', '10'] },
				{ coord: [1, 1], value: ['.', '2'] },
			],
		});
	});

	it('validates the grid count and dimensions before decoding any clues', () => {
		const decode = vi.fn();
		expect(() => parseFaceClues('1\n\n2', decode)).toThrow(
			'Expected 1 text grids'
		);
		expect(() =>
			parseVertexClues('12\n\n3', decode, { gridCount: 2 })
		).toThrow('Line 3, column 1: Expected 2 slots, received 1');
		expect(decode).not.toHaveBeenCalled();
	});
});

describe('parseTextGrids', () => {
	it.each(['\t\t', '    ', '\t  '])(
		'removes common indentation %j without shifting coordinates',
		(indentation) => {
			const visitor = vi.fn();
			expect(
				parseTextGrids(
					`\n${indentation}.W.\n${indentation}B..\n${indentation}\n`,
					visitor
				)
			).toEqual({ width: 3, height: 2 });
			expect(visitor.mock.calls).toEqual([
				[['W'], [1, 0]],
				[['B'], [0, 1]],
			]);
		}
	);

	it('removes indentation independently from CRLF-separated grids', () => {
		const visitor = vi.fn();
		expect(
			parseTextGrids(
				'\r\n\t.W\r\n\tB.\r\n \t\r\n    .3\r\n    2.\r\n\t',
				visitor,
				{ gridCount: 2 }
			)
		).toEqual({ width: 2, height: 2 });
		expect(visitor.mock.calls).toEqual([
			[
				['W', '3'],
				[1, 0],
			],
			[
				['B', '2'],
				[0, 1],
			],
		]);
	});

	it('ignores whitespace anywhere in a row without creating empty cells', () => {
		const visitor = vi.fn();
		expect(parseTextGrids('  .\tA \u00a0.\n  B . . ', visitor)).toEqual({
			width: 3,
			height: 2,
		});
		expect(visitor.mock.calls).toEqual([
			[['A'], [1, 0]],
			[['B'], [0, 1]],
		]);
	});

	it('still rejects ragged indented grids before visiting', () => {
		const visitor = vi.fn();
		expect(() => parseTextGrids('\t..\n\t.', visitor)).toThrow(
			'Line 2, column 2: Expected 2 slots, received 1'
		);
		expect(visitor).not.toHaveBeenCalled();
	});

	it('visits non-empty positions in row-major order with zero-based coordinates', () => {
		const visitor = vi.fn();
		expect(parseTextGrids('\n.A.\nB..\n..C\n', visitor)).toEqual({
			width: 3,
			height: 3,
		});
		expect(visitor.mock.calls).toEqual([
			[['A'], [1, 0]],
			[['B'], [0, 1]],
			[['C'], [2, 2]],
		]);
	});

	it('counts matching bracket groups as single cells across multiple grids', () => {
		const visitor = vi.fn();
		expect(
			parseTextGrids('. [10] {123}\n(12) . 3\n\n. A B\nC . D', visitor)
		).toEqual({ width: 3, height: 2 });
		expect(visitor.mock.calls).toEqual([
			[
				['10', 'A'],
				[1, 0],
			],
			[
				['123', 'B'],
				[2, 0],
			],
			[
				['12', 'C'],
				[0, 1],
			],
			[
				['3', 'D'],
				[2, 1],
			],
		]);
	});

	it('passes hashes through as dark-square clues rather than empty cells', () => {
		const visitor = vi.fn();
		expect(parseTextGrids('. #\n# .', visitor)).toEqual({
			width: 2,
			height: 2,
		});
		expect(visitor.mock.calls).toEqual([
			[['#'], [1, 0]],
			[['#'], [0, 1]],
		]);
	});

	it.each([
		'[10',
		'(10]',
		'{10)',
		'[]',
		'{}',
		'()',
		'[{10}]',
		'10]',
		'[10\n]',
	])('rejects malformed bracket groups before visiting: %j', (text) => {
		const visitor = vi.fn();
		expect(() => parseTextGrids(text, visitor)).toThrow(/bracket/);
		expect(visitor).not.toHaveBeenCalled();
	});

	it.each([
		['[12)', 'Invalid bracketed clue'],
		[']', 'Unexpected closing bracket'],
	])(
		'reports the original source position of %s in a later grid',
		(clue, message) => {
			const text = `\r\n. .\r\n \r\n\r\n  [10] ${clue}`;
			expect(() => parseTextGrids(text, vi.fn())).toThrow(
				`Line 5, column 8: ${message}`
			);
		}
	);

	it('passes values from any number of grids to the visitor', () => {
		const visitor = vi.fn();
		expect(
			parseTextGrids('A.\n..\n\n\n..\n.B\n \n..\nC.', visitor)
		).toEqual({ width: 2, height: 2 });
		const calls = [
			[
				['A', '.', '.'],
				[0, 0],
			],
			[
				['.', '.', 'C'],
				[0, 1],
			],
			[
				['.', 'B', '.'],
				[1, 1],
			],
		];
		expect(visitor.mock.calls).toEqual(calls);
	});

	it('supports CRLF grids and visits a coordinate only once', () => {
		const visitor = vi.fn();
		parseTextGrids('.W\r\n..\r\n\r\n.3\r\n..', visitor, {
			gridCount: 2,
		});
		expect(visitor.mock.calls).toEqual([
			[
				['W', '3'],
				[1, 0],
			],
		]);
	});

	it('returns dimensions without visiting empty grids', () => {
		const visitor = vi.fn();
		expect(parseTextGrids('..\n..', visitor)).toEqual({
			width: 2,
			height: 2,
		});
		expect(visitor).not.toHaveBeenCalled();
	});

	it.each(['', '\n \r\n\t'])('rejects empty input %j', (text) => {
		expect(() => parseTextGrids(text, vi.fn())).toThrow(
			'Expected at least one cell'
		);
	});

	it.each([
		['A.\n.', 'Line 2, column 1: Expected 2 slots, received 1'],
		['A.\n..\n\n..', 'Line 4, column 1: Expected 2 data rows, received 1'],
		[
			'A.\n..\n\n...\n...',
			'Line 4, column 1: Expected 2 slots, received 3',
		],
		[
			'A.\n...\n\n..\n...',
			'Line 2, column 1: Expected 2 slots, received 3',
		],
	])('validates all dimensions before visiting %j', (text, message) => {
		const visitor = vi.fn();
		expect(() => parseTextGrids(text, visitor)).toThrow(message);
		expect(visitor).not.toHaveBeenCalled();
	});

	it('validates a required grid count before visiting', () => {
		const visitor = vi.fn();
		expect(() => parseTextGrids('A', visitor, { gridCount: 2 })).toThrow(
			'Expected 2 text grids, received 1'
		);
		expect(visitor).not.toHaveBeenCalled();
	});

	it('propagates visitor errors', () => {
		expect(() =>
			parseTextGrids('A', () => {
				throw new Error('Invalid clue');
			})
		).toThrow('Invalid clue');
	});
});

describe('parseDoubledResolutionGrid', () => {
	it('counts leading blank lines and indentation in bracket errors', () => {
		expect(() => parseDoubledResolutionGrid('\n  .-]', {})).toThrow(
			'Line 2, column 5: Unexpected closing bracket'
		);
	});

	it('visits pearls at doubled-resolution coordinates', () => {
		const faces = vi.fn();
		const edges = vi.fn();
		const vertices = vi.fn();
		expect(
			parseDoubledResolutionGrid('·-[12]-·\n|o|#|\n·-o-·\n|#|o|\n·-·-·', {
				faces,
				edges,
				vertices,
			})
		).toEqual({ width: 2, height: 2 });
		expect(vertices.mock.calls).toEqual([
			[['12'], [2, 0]],
			[['o'], [2, 2]],
		]);
		expect(edges.mock.calls).toEqual([]);
		expect(faces.mock.calls).toEqual([
			[['o'], [1, 1]],
			[['o'], [3, 3]],
		]);
	});

	it('treats dots as clues on edges and faces but not vertices', () => {
		const edges = vi.fn();
		const faces = vi.fn();
		const vertices = vi.fn();
		parseDoubledResolutionGrid(
			`. [12] .
.   .  |
·   -  ·`,
			{ edges, faces, vertices }
		);
		expect(edges.mock.calls).toEqual([
			[['12'], [1, 0]],
			[['.'], [0, 1]],
		]);
		expect(faces.mock.calls).toEqual([[['.'], [1, 1]]]);
		expect(vertices).not.toHaveBeenCalled();
	});

	it('rejects a ragged final row before visiting earlier clues', () => {
		const vertices = vi.fn();
		const text = `o-·
|#|
·-`;
		expect(() => parseDoubledResolutionGrid(text, { vertices })).toThrow(
			'Line 3, column 1: Expected 3 slots, received 2'
		);
		expect(vertices).not.toHaveBeenCalled();
	});

	it.each([
		['·-·-', 'width must be odd'],
		['·-·\n|#|\n', 'height must be odd'],
		['·-·\n\n·-·', 'Expected 1 text grids, received 2'],
	])('rejects invalid input %j', (text, message) => {
		expect(() => parseDoubledResolutionGrid(text, {})).toThrow(message);
	});

	it('rejects malformed bracketed values', () => {
		expect(() =>
			parseDoubledResolutionGrid('·-[12\n|-#-|\n·-·-·', {})
		).toThrow('bracket');
	});
});
