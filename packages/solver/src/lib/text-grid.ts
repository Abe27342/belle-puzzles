import { Point } from './graph/point.js';
import { gridCells, squareGridSize } from './grid/ast.js';
import { materializeBoard, type Board } from './grid/board.js';
import { parseGrid } from './grid/parser.js';
import { ParseError } from './parsing/parse-error.js';
import { parseDecimalInteger } from './puzzle-numbers.js';
import type { GridFace, VertexGridSizeProps } from './graph/cartesian-grid.js';

export type TextGridVisitor = (values: readonly string[], coord: Point) => void;

export function parseRectangle(text: string, gridCount?: number) {
	const document = parseGrid(text, 'square', gridCount);
	for (const row of document.layers[0].rows) {
		const hole = row.slots.find((slot) => slot.type === 'hole');
		if (hole) {
			throw new ParseError(
				text,
				'This puzzle does not support missing cells (~).',
				hole.span.start,
				hole.span.end
			);
		}
	}
	return document;
}

export interface TextGridParseOptions {
	/** Require this number of grids, for puzzle formats with a fixed layout. */
	gridCount?: number;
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
 * Width and height count written positions. {@link parseGrid} validates every
 * layer before the first visitor call. Use {@link parseFaceClues} or
 * {@link parseVertexClues} to collect decoded clues.
 */
export function parseTextGrids(
	text: string,
	visitor: TextGridVisitor,
	options: TextGridParseOptions = {}
): { width: number; height: number } {
	const document = parseRectangle(text, options.gridCount);
	for (const { address, slots } of gridCells(document)) {
		const values = slots.map((cell) => cell.value);
		if (values.some((value) => !isEmptyGridCharacter(value))) {
			visitor(values, new Point(address.x, address.y));
		}
	}
	return squareGridSize(document);
}

export interface LocatedClue<T> {
	coord: Point;
	value: T;
}

export interface ParsedFaceClues<T> {
	board: Board<'square'>;
	givens: Map<GridFace, T>;
}

export interface ParsedVertexClues<T> extends VertexGridSizeProps {
	givens: LocatedClue<T>[];
}

type ClueDecoder<T> = (values: readonly string[], coord: Point) => T;

/** Decode non-empty positions in source order, keyed by the puzzle's own faces. */
export function parseFaceClues<T>(
	text: string,
	decode: ClueDecoder<T>,
	{
		gridCount = 1,
		allowHoles = false,
	}: TextGridParseOptions & { allowHoles?: boolean } = {}
): ParsedFaceClues<T> {
	const { gridType, graph, cells } = materializeBoard(
		allowHoles
			? parseGrid(text, 'square', gridCount)
			: parseRectangle(text, gridCount)
	);
	const givens = new Map<GridFace, T>();
	for (const [face, slots] of cells) {
		const values = slots.map((cell) => cell.value);
		if (values.some((value) => !isEmptyGridCharacter(value))) {
			givens.set(face, decode(values, face.coord()));
		}
	}
	return { board: { gridType, graph }, givens };
}

/** Collect clues in vertex coordinates, with dimensions measured in vertices. */
export function parseVertexClues<T>(
	text: string,
	decode: ClueDecoder<T>,
	{ gridCount = 1 }: TextGridParseOptions = {}
): ParsedVertexClues<T> {
	const givens: LocatedClue<T>[] = [];
	const { width, height } = parseTextGrids(
		text,
		(values, coord) => {
			givens.push({ coord, value: decode(values, coord) });
		},
		{ gridCount }
	);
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
	const document = parseRectangle(text, 1);
	const { width, height } = squareGridSize(document);
	const { rows } = document.layers[0];
	if (width % 2 === 0) {
		const { start, end } = rows[0].span;
		throw new ParseError(
			text,
			'Doubled-resolution grid width must be odd',
			start,
			end
		);
	}
	if (height % 2 === 0) {
		const { start, end } = rows[height - 1].span;
		throw new ParseError(
			text,
			'Doubled-resolution grid height must be odd',
			start,
			end
		);
	}
	for (const { address, slots } of gridCells(document)) {
		const { x, y } = address;
		const { value } = slots[0];
		const coord = new Point(x, y);
		if (x % 2 === 1 && y % 2 === 1) {
			if (value !== '#') {
				visitors.faces?.([value], coord);
			}
		} else if (x % 2 !== y % 2) {
			if (value !== (x % 2 === 1 ? '-' : '|')) {
				visitors.edges?.([value], coord);
			}
		} else if (value !== '.' && value !== '·') {
			visitors.vertices?.([value], coord);
		}
	}
	return { width: (width - 1) / 2, height: (height - 1) / 2 };
}
