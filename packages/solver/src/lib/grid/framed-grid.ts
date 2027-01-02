import { Point } from '../graph/point.js';
import type { CartesianScene, SceneMark } from '../scene/scene.js';
import { parseRectangle, parseTextGrids } from '../text-grid.js';
import { materializeBoard } from './board.js';

export const frameInstructions =
	'Enclose rows in | and use matching +---+ lines with one dash per column. Use dots for missing clues or omit empty gutters.';

/** Gutter coordinates are relative to the first playable cell, not the frame. */
export function parseFramedGrid(text: string) {
	const lines = text
		.trim()
		.split(/\r\n?|\n/)
		.map((line) => line.replace(/\s/g, ''));
	const isFrame = (line: string) => /^\+-+\+$/.test(line);
	const top = isFrame(lines[0]) ? 0 : 1;
	const bottom = lines.length - (isFrame(lines[lines.length - 1]) ? 1 : 2);
	const frame = lines[top];
	if (bottom <= top + 1 || !isFrame(frame) || frame !== lines[bottom]) {
		throw new Error(
			'Expected matching +---+ frame lines above and below the board'
		);
	}
	const width = frame.length - 2;
	const rows = lines.slice(top + 1, bottom);
	const gutters = new Map<Point, string>();
	function readGutter(line: string, x: number, y: number, length: number) {
		const size = parseTextGrids(
			line,
			([token], coord) => gutters.set(new Point(x + coord.x, y), token),
			{ gridCount: 1 }
		);
		if (size.width !== length) {
			throw new Error(`Expected ${length} gutter cells at ${x},${y}`);
		}
	}
	if (top) {
		readGutter(lines[0], 0, -1, width);
	}
	const interior = rows.map((line, y) => {
		const parts = line.split('|');
		if (parts.length !== 3 || !parts[1]) {
			throw new Error(`Expected |cells| in board row ${y + 1}`);
		}
		if (parts[0]) {
			readGutter(parts[0], -1, y, 1);
		}
		if (parts[2]) {
			readGutter(parts[2], width, y, 1);
		}
		return parts[1];
	});
	if (bottom + 1 < lines.length) {
		readGutter(lines[bottom + 1], 0, rows.length, width);
	}
	const board = materializeBoard(parseRectangle(interior.join('\n'), 1));
	if (board.graph.faceWidth !== width) {
		throw new Error('Frame width must match the grid');
	}
	const columns = [...board.graph.faceColumns()];
	const linesByRow = [...board.graph.faceRows()];
	function getInwardLine({ x, y }: Point) {
		const line = x === -1 || x === width ? linesByRow[y] : columns[x];
		return x === width || y === rows.length ? [...line].reverse() : line;
	}
	return { board, gutters, getInwardLine };
}

export function renderFramedScene(
	{
		faceWidth: width,
		faceHeight: height,
	}: { faceWidth: number; faceHeight: number },
	marks: readonly SceneMark[],
	sides: 'all' | 'top-left' = 'all'
): CartesianScene {
	const cells = [];
	const borders: SceneMark[] = [];
	const all = sides === 'all';
	for (let y = -1; y < height + Number(all); y++) {
		for (let x = -1; x < width + Number(all); x++) {
			cells.push({ x, y });
		}
	}
	for (let x = 0; x < width; x++) {
		for (const y of all ? [-1, 2 * height - 1] : [-1]) {
			borders.push({
				kind: 'border',
				layer: 'given',
				side: 'bottom',
				x: 2 * x + 1,
				y,
			});
		}
	}
	for (let y = 0; y < height; y++) {
		for (const x of all ? [-1, 2 * width - 1] : [-1]) {
			borders.push({
				kind: 'border',
				layer: 'given',
				side: 'right',
				x,
				y: 2 * y + 1,
			});
		}
	}
	return { type: 'square', cells, marks: [...borders, ...marks] };
}
