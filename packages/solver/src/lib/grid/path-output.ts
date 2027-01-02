import { cdot } from '../cartesian-grid-puzzle.js';
import {
	type Point,
	hexagonalTiling,
	squareTiling,
	triangularTiling,
} from '../graph/index.js';
import type { PolyominoRooms } from '../polyomino-rooms.js';
import type { GridType } from './ast.js';
import type { BoardFace, BoardGraphTypes, ParsedBoard } from './board.js';

/** Sparse rows allow translated patches and holes without padding every line to the same width. */
class PathCanvas {
	private readonly rows = new Map<number, Map<number, string>>();
	private left = Infinity;
	private right = -Infinity;
	private top = Infinity;
	private bottom = -Infinity;

	constructor(
		private readonly scaleX: number,
		private readonly scaleY: number
	) {}

	private put(x: number, y: number, glyph: string) {
		let row = this.rows.get(y);
		if (!row) {
			row = new Map();
			this.rows.set(y, row);
		}
		row.set(x, glyph);
		this.left = Math.min(this.left, x);
		this.right = Math.max(this.right, x);
		this.top = Math.min(this.top, y);
		this.bottom = Math.max(this.bottom, y);
	}

	label(point: Point, text: string) {
		const start = point.x * this.scaleX - Math.floor(text.length / 2);
		for (let i = 0; i < text.length; i++) {
			this.put(start + i, point.y * this.scaleY, text[i]);
		}
	}

	segment(a: Point, b: Point, endpoint = '+', fill?: string) {
		const dx = (b.x - a.x) * this.scaleX;
		const dy = (b.y - a.y) * this.scaleY;
		const length = Math.max(Math.abs(dx), Math.abs(dy));
		const stroke =
			dx === 0 ? '|' : dy === 0 ? '-' : dx * dy > 0 ? '\\' : '/';
		for (let i = 0; i <= length; i++) {
			this.put(
				a.x * this.scaleX + Math.round((dx * i) / length),
				a.y * this.scaleY + Math.round((dy * i) / length),
				i === 0 || i === length ? endpoint : fill ?? stroke
			);
		}
	}

	render(rectangular: boolean) {
		const lines: string[] = [];
		for (let y = this.top; y <= this.bottom; y++) {
			const line: string[] = [];
			for (const [x, glyph] of this.rows.get(y) ?? []) {
				line[x - this.left] = glyph;
			}
			if (rectangular) {
				line.length = this.right - this.left + 1;
			}
			lines.push(Array.from(line, (c) => c ?? ' ').join(''));
		}
		return lines.join('\n') + (rectangular ? '\n' : '');
	}
}

export function renderLatticePath<G extends GridType>(
	board: ParsedBoard<G>,
	givens: ReadonlyMap<BoardFace<G>, number>,
	placement: 'along' | 'across',
	active: ReadonlySet<BoardGraphTypes<G>['edge']>,
	rooms?: PolyominoRooms<BoardFace<G>>
) {
	const { graph, document } = board;
	const square = board.gridType === 'square';
	// Make diagonal strokes advance one column per row. A tiling and its
	// dual exchange the two slopes (1:1 and 1:3) in drawing coordinates.
	const steep =
		placement === 'along'
			? board.gridType === 'triangular'
			: board.gridType === 'hexagonal';
	let width = 1;
	for (const value of givens.values()) {
		width = Math.max(width, String(value).length);
	}
	// Adjacent labels on a row are two lattice units apart. Leave space for a stroke.
	const halfSpan = Math.floor(width / 2) + 1;
	const scaleY = steep ? Math.ceil(halfSpan / 3) : Math.max(2, halfSpan);
	const canvas = square
		? new PathCanvas(halfSpan, 1)
		: new PathCanvas(steep ? 3 * scaleY : scaleY, scaleY);
	// The compact square layout uses the only space between cells for the path.
	if (rooms && !square) {
		for (const edge of graph.edges()) {
			const [a, b] = edge.incidentFaces();
			if (a && b && !rooms.sameRoom(a, b)) {
				const [u, v] = edge.vertices;
				canvas.segment(u.point, v.point, ':', ':');
			}
		}
	}
	if (placement === 'along') {
		for (const vertex of graph.vertices()) {
			canvas.label(vertex.point, square ? cdot : '.');
		}
	}
	for (const edge of active) {
		if (placement === 'along') {
			const [a, b] = edge.vertices;
			canvas.segment(a.point, b.point, square ? cdot : '+');
		} else {
			const [a, b] = edge.incidentFaces();
			canvas.segment(a.center, b.center);
		}
	}
	for (const face of graph.faces()) {
		const text = givens.get(face)?.toString();
		if (text !== undefined || placement === 'across') {
			canvas.label(face.center, text ?? (square ? cdot : '.'));
		}
	}
	for (const row of document.layers[0].rows) {
		for (const slot of row.slots) {
			if (slot.type === 'hole') {
				const at = slot.address;
				canvas.label(
					at.representative
						? triangularTiling.center(at)
						: (square ? squareTiling : hexagonalTiling).center(at),
					'~'
				);
			}
		}
	}
	return canvas.render(square);
}
