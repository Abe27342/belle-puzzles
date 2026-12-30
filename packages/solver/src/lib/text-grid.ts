import { Point } from './graph/point.js';
import { parseDecimalInteger } from './puzzle-numbers.js';
import type {
	FaceGridSizeProps,
	VertexGridSizeProps,
} from './graph/cartesian-grid.js';

export type TextGridVisitor = (values: readonly string[], coord: Point) => void;

export interface TextGridParseOptions {
	/** Require this number of grids, for puzzle formats with a fixed layout. */
	gridCount?: number;
}

export interface GridToken {
	value: string;
	spelling: string;
	line: number;
	column: number;
	endColumn: number;
}

/** One-based source positions, with an exclusive end column. */
export function tokenizeGridRow(
	source: string,
	lineNumber: number
): GridToken[] {
	const columns = Array.from(source.matchAll(/\S/g), (match) => match.index);
	const line = columns.map((column) => source[column]).join('');
	const values: GridToken[] = [];
	const pairs: Record<string, string> = {
		'{': '}',
		'(': ')',
		'[': ']',
	};
	for (let index = 0; index < line.length; index++) {
		const start = index;
		const column = columns[start] + 1;
		const character = line[index];
		let value = character;
		const closing = pairs[character];
		if (closing !== undefined) {
			const end = line.indexOf(closing, index + 1);
			value = line.slice(index + 1, end);
			if (end < 0 || value.length === 0 || /[{}()[\]]/.test(value)) {
				throw new Error(
					`Invalid bracketed clue at line ${lineNumber}, column ${column}`
				);
			}
			index = end;
		} else if (/[})\]]/.test(character)) {
			throw new Error(
				`Unexpected closing bracket at line ${lineNumber}, column ${column}`
			);
		}
		values.push({
			value,
			spelling: line.slice(start, index + 1),
			line: lineNumber,
			column,
			endColumn: columns[index] + 2,
		});
	}
	return values;
}

function parseGridRow(line: string, lineNumber: number) {
	return tokenizeGridRow(line, lineNumber).map((token) => token.value);
}

/** Split on blank lines without discarding indentation or original line numbers. */
export function* splitTextGrids(text: string) {
	const lines = text.split(/\r\n?|\n/);
	for (let start = 0; start < lines.length; ) {
		if (!lines[start].trim()) {
			start++;
			continue;
		}
		let end = start + 1;
		while (end < lines.length && lines[end].trim()) {
			end++;
		}
		yield { lines: lines.slice(start, end), firstLine: start + 1 };
		start = end;
	}
}

/** Whether a grid character is an empty placeholder. */
export function isEmptyGridCharacter(value: string): boolean {
	return value === '.';
}

/** Parse a nonnegative decimal integer, throwing with its grid coordinate otherwise. */
export function parseNumber(value: string, coord: Point): number {
	const number = parseDecimalInteger(value);
	if (number === undefined) {
		throw new Error(`Invalid number at ${coord}: ${JSON.stringify(value)}`);
	}
	return number;
}

const validDirectionalGlyphs = {
	N: ['N', 'U', '^'],
	E: ['E', 'R', '>'],
	W: ['W', 'L', '<'],
	S: ['S', 'D', 'v'],
};

const directionalGlyphToHeading: Record<string, 'N' | 'E' | 'W' | 'S'> = {};
for (const [heading, glyphs] of Object.entries(validDirectionalGlyphs)) {
	for (const glyph of glyphs) {
		directionalGlyphToHeading[glyph] = heading as 'N' | 'E' | 'W' | 'S';
	}
}
/** Normalize a NEWS/LRUD direction to a cardinal heading, or throw with its coordinate. */
export function parseDirection(
	value: string,
	coord: Point
): 'N' | 'E' | 'W' | 'S' {
	const heading = directionalGlyphToHeading[value];
	if (heading !== undefined) {
		return heading;
	}
	throw new Error(`Invalid direction at ${coord}: ${JSON.stringify(value)}`);
}

export function parseNumberedArrow(
	[number, direction]: readonly string[],
	coord: Point,
	puzzleName: string
) {
	if (isEmptyGridCharacter(number) || isEmptyGridCharacter(direction)) {
		throw new Error(
			`${puzzleName} clue at ${coord} requires both a number and a direction`
		);
	}
	const heading = parseDirection(direction, coord);
	return { value: parseNumber(number, coord), heading };
}

/** Parse a B/W pearl color, case-insensitively, or throw with its coordinate. */
export function parsePearlColor(
	value: string,
	coord: Point
): 'black' | 'white' {
	switch (value) {
		case 'B':
		case 'b':
			return 'black';
		case 'W':
		case 'w':
			return 'white';
		default:
			throw new Error(
				`Invalid pearl color at ${coord}: ${JSON.stringify(value)}`
			);
	}
}

/**
 * Parse rectangular cell grids separated by one or more blank lines.
 * Whitespace other than line endings is ignored; LF, CRLF, and CR are supported.
 * Each character is one cell, except values enclosed in matching {}, (), or []
 * delimiters, whose contents form one cell. All grids must have the same dimensions.
 * A dot is empty; a hash is a dark-square clue, passed through to the visitor.
 *
 * The visitor runs in row-major order at each position where any grid contains a
 * non-empty value (anything other than "."). The visitor
 * receives the values from all grids in input order, including empty values,
 * and a zero-based [x, y] coordinate with y increasing downwards.
 *
 * Returned width and height count cell positions, using vertex (go-style)
 * dimensions, not edge spans or face counts. Vertex-clue puzzles can use them
 * directly. If characters represent faces, add 1 to both dimensions when
 * constructing a CartesianGridGraph; clue coordinates themselves stay unchanged.
 * All dimensions are validated before the visitor is called.
 */
export function parseTextGrids(
	text: string,
	visitor: TextGridVisitor,
	options: TextGridParseOptions = {}
): { width: number; height: number } {
	const grids = Array.from(splitTextGrids(text), ({ lines, firstLine }) =>
		lines.map((line, index) => parseGridRow(line, firstLine + index))
	);
	if (!grids.length) {
		throw new Error('Expected at least one non-empty text grid');
	}
	if (options.gridCount !== undefined && grids.length !== options.gridCount) {
		throw new Error(
			`Expected ${options.gridCount} text grids, received ${grids.length}`
		);
	}
	const height = grids[0].length;
	const width = grids[0][0].length;
	for (const [index, lines] of grids.entries()) {
		if (lines.length !== height) {
			throw new Error(`Grid ${index + 1} must have ${height} rows`);
		}
		if (lines.some((line) => line.length !== width)) {
			throw new Error(
				`Grid ${index + 1} must have ${width} columns in every row`
			);
		}
	}

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const values = grids.map((grid) => grid[y][x]);
			if (values.some((value) => !isEmptyGridCharacter(value))) {
				visitor(values, new Point(x, y));
			}
		}
	}
	return { width, height };
}

export interface LocatedClue<T> {
	coord: Point;
	value: T;
}

export interface ParsedFaceClues<T> extends FaceGridSizeProps {
	givens: LocatedClue<T>[];
}

export interface ParsedVertexClues<T> extends VertexGridSizeProps {
	givens: LocatedClue<T>[];
}

type ClueDecoder<T> = (values: readonly string[], coord: Point) => T;

function collectClues<T>(
	text: string,
	decode: ClueDecoder<T>,
	{ gridCount = 1 }: TextGridParseOptions = {}
) {
	const givens: LocatedClue<T>[] = [];
	const size = parseTextGrids(
		text,
		(values, coord) => {
			givens.push({ coord, value: decode(values, coord) });
		},
		{ gridCount }
	);
	return { ...size, givens };
}

/** Collect one clue per non-empty position in row-major order. Input cells count faces; expects one grid unless `gridCount` is supplied. */
export function parseFaceClues<T>(
	text: string,
	decode: ClueDecoder<T>,
	options?: TextGridParseOptions
): ParsedFaceClues<T> {
	const { width, height, givens } = collectClues(text, decode, options);
	return { faceWidth: width, faceHeight: height, givens };
}

/** Like {@link parseFaceClues}, but input positions count vertices. */
export function parseVertexClues<T>(
	text: string,
	decode: ClueDecoder<T>,
	options?: TextGridParseOptions
): ParsedVertexClues<T> {
	const { width, height, givens } = collectClues(text, decode, options);
	return { vertexWidth: width, vertexHeight: height, givens };
}

/**
 * Parse a doubled-resolution grid in which vertices, edges, and faces occupy
 * even/even, odd/even or even/odd, and odd/odd coordinates respectively.
 *
 * Independent visitors receive non-empty values in row-major order at their
 * doubled-resolution coordinates. Empty positions use the matching
 * doubled-grid character: # for faces, - for horizontal edges, | for vertical
 * edges, and . or · for vertices. Bracketed values occupy one doubled-grid
 * position, just as they do in a normal text grid.
 */
export function parseDoubledResolutionGrid(
	text: string,
	visitors: {
		faces?: TextGridVisitor;
		edges?: TextGridVisitor;
		vertices?: TextGridVisitor;
	}
): { width: number; height: number } {
	const source = text.trimEnd().split(/\r\n?|\n/);
	const start = source.findIndex((line) => line.trim());
	if (start < 0) {
		throw new Error(
			'Expected at least one non-empty doubled-resolution text grid'
		);
	}

	const lines = source
		.slice(start)
		.map((line, row) => parseGridRow(line, start + row + 1));
	const width = lines[0].length;
	if (width === 0 || width % 2 === 0) {
		throw new Error('Doubled-resolution grid width must be odd');
	}
	if (lines.length === 0 || lines.length % 2 === 0) {
		throw new Error('Doubled-resolution grid height must be odd');
	}
	for (const [row, line] of lines.entries()) {
		if (line.length !== width) {
			throw new Error(`Grid must have ${width} columns in every row`);
		}
		for (let x = 0; x < line.length; x++) {
			const value = line[x];
			const coord = new Point(x, row);
			if (x % 2 === 1 && row % 2 === 1) {
				if (value !== '#') {
					visitors.faces?.([value], coord);
				}
			} else if (x % 2 === 1) {
				if (value !== '-') {
					visitors.edges?.([value], coord);
				}
			} else if (row % 2 === 1) {
				if (value !== '|') {
					visitors.edges?.([value], coord);
				}
			} else if (value !== '.' && value !== '·') {
				visitors.vertices?.([value], coord);
			}
		}
	}

	// Face width/height
	return {
		width: (width - 1) / 2,
		height: (lines.length - 1) / 2,
	};
}
