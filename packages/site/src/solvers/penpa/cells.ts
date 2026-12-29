/*
 * Maps lattice addresses to the point IDs described in `penpa.ts`. There are
 * two steps: locate each cell on an unbounded staggered grid, then translate
 * the whole scene into Penpa's finite, padded point array.
 *
 * [Hexagonal row offsets](./hexagonal-coordinates.svg)
 * [Triangle orientations and anchor vertices](./triangular-coordinates.svg)
 *
 * In units of the horizontal lattice spacing, increasing `x` moves right
 * by one and increasing `y` moves down one row and right by half. Penpa
 * instead shifts only odd rows right by half. Thus the lattice position
 * `x + y / 2` falls at column `i = x + floor(y / 2)` on row `j = y`,
 * including for negative rows. This locates a hexagon center (block 0)
 * or a triangular grid vertex. For triangles the representative matters:
 *
 * - An up triangle has its apex at that vertex: block 1, column i.
 * - A down triangle has its upper-left corner there. Penpa indexes it by
 *   its upper-right corner instead: block 2, column i + 1, on the same row.
 *
 * `computeCellLayout` shifts the leftmost column to 2 and the top row to
 * 2 or 3. The vertical shift must be even to preserve the stagger. `span`
 * is the minimum stride that fits both axes with two slots of padding on
 * each side. Each geometry inverts Penpa's sizing formula to choose the
 * constructor argument `n`; the actual stride can exceed `span`.
 *
 * For example, a scene containing only the two triangles at (0, 0) needs
 * span 6. With n = 2 the stride is 6. The up triangle is at (2, 2) in
 * block 1 (ID 50); the down triangle is at (3, 2) in block 2 (ID 87).
 * They share a sloping edge. These IDs depend on the whole scene, so marks
 * refer to cells by address, not by ID or by position in `centerlist`.
 *
 * `centerBlocks` tells the hole search which blocks to visit: [0] for
 * hexagons, [1, 2] for triangles. Flooding across `adjacent` centers from
 * the padding distinguishes exterior space from enclosed missing cells.
 */
import type { HexagonalScene, TriangularScene } from '@belle-puzzles/solver';
import { SurfaceStyle } from './constants';
import { setResolution, type CellPuzzle } from './penpa';

/** A scene whose playable cells are listed explicitly by lattice address. */
type CellScene = HexagonalScene | TriangularScene;
type Address = CellScene['cells'][number];

interface Geometry {
	// Penpa stores each family of points in a separate stride-by-stride block.
	centerBlocks: number[];
	position(address: Address): { column: number; block: number };
	createPuzzle(span: number): {
		puzzle: CellPuzzle;
		stride: number;
		size: number;
	};
}

const hexagonal: Geometry = {
	centerBlocks: [0],
	position({ x, y, representative }) {
		if (representative !== undefined) {
			throw new Error('Invalid hexagonal address.');
		}
		// Penpa offsets odd rows half a cell to the right.
		return { column: x + Math.floor(y / 2), block: 0 };
	},
	createPuzzle(span) {
		const size = window.Penpa.displaySize;
		const n = Math.ceil((span - 1) / 3);
		return {
			puzzle: new window.Penpa.Puzzle_hex(n, n, size),
			stride: 3 * n + 1,
			size,
		};
	},
};

const triangular: Geometry = {
	centerBlocks: [1, 2],
	position({ x, y, representative }) {
		if (typeof representative?.up !== 'boolean') {
			throw new Error('Invalid triangular address.');
		}
		// Up triangles belong to their apex, down triangles to their upper-right vertex.
		const { up } = representative;
		return {
			column: x + Math.floor(y / 2) + (up ? 0 : 1),
			block: up ? 1 : 2,
		};
	},
	createPuzzle(span) {
		const size = 54;
		// Puzzle_tri sets n0 = floor(4*n/3) + 4.
		const n = Math.ceil(((span - 4) * 3) / 4);
		const puzzle = new window.Penpa.Puzzle_tri(n, n, size);
		return { puzzle, stride: puzzle.n0, size };
	},
};

function addressKey({ x, y, representative }: Address) {
	if (
		!Number.isInteger(x) ||
		!Number.isInteger(y) ||
		(representative !== undefined &&
			typeof representative?.up !== 'boolean')
	) {
		throw new Error('Invalid Penpa cell address.');
	}
	return `${x},${y},${representative?.up}`;
}

function computeCellLayout(cells: Address[], geometry: Geometry) {
	let left = Infinity,
		right = -Infinity,
		top = Infinity,
		bottom = -Infinity;
	const positions = cells.map((address) => {
		const key = addressKey(address);
		const { column, block } = geometry.position(address);
		left = Math.min(left, column);
		right = Math.max(right, column);
		top = Math.min(top, address.y);
		bottom = Math.max(bottom, address.y);
		return { key, column, row: address.y, block };
	});
	// Translate by an even row count to preserve stagger, leaving two padding
	// cells on each side for Penpa's neighbor tables.
	const origin = 2 * Math.floor(top / 2);
	const span = Math.max(right - left, bottom - origin) + 5;
	if (!Number.isInteger(span) || span > 154) {
		throw new Error('Invalid Penpa grid extent.');
	}
	return { positions, left, origin, span };
}

function indexCellPoints(
	{ positions, left, origin }: ReturnType<typeof computeCellLayout>,
	stride: number
) {
	const indices = new Map<string, number>();
	for (const { key, column, row, block } of positions) {
		const id =
			block * stride * stride +
			(row - origin + 2) * stride +
			column -
			left +
			2;
		indices.set(key, id);
	}
	return indices;
}

// Flood from the padding so only enclosed gaps are painted black.
function shadeEnclosedHoles(
	puzzle: CellPuzzle,
	stride: number,
	blocks: number[]
) {
	const missing = new Set<number>();
	const outside: number[] = [];
	for (const block of blocks) {
		for (let y = 1; y < stride - 1; y++) {
			for (let x = 1; x < stride - 1; x++) {
				const id = block * stride * stride + y * stride + x;
				missing.add(id);
				if (
					x === 1 ||
					y === 1 ||
					x === stride - 2 ||
					y === stride - 2
				) {
					outside.push(id);
				}
			}
		}
	}
	for (const id of puzzle.centerlist) {
		missing.delete(id);
	}
	for (const id of outside) {
		if (missing.delete(id)) {
			outside.push(...puzzle.point[id].adjacent);
		}
	}
	for (const id of missing) {
		puzzle.pu_q.surface[id] = SurfaceStyle.SolidBlack;
	}
}

function fitCanvasToCells(puzzle: CellPuzzle, size: number) {
	let left = Infinity,
		right = -Infinity,
		top = Infinity,
		bottom = -Infinity;
	for (const id of puzzle.centerlist) {
		for (const corner of puzzle.point[id].surround) {
			const { x, y } = puzzle.point[corner];
			left = Math.min(left, x);
			right = Math.max(right, x);
			top = Math.min(top, y);
			bottom = Math.max(bottom, y);
		}
	}
	puzzle.canvasx = Math.ceil(right - left + size);
	puzzle.canvasy = Math.ceil(bottom - top + size);
	puzzle.point_move(size / 2 - left + 0.5, size / 2 - top + 0.5, 0);
}

export function prepareCellBoard(scene: CellScene, pixelRatio: number) {
	const geometry = scene.type === 'triangular' ? triangular : hexagonal;
	const layout = computeCellLayout(scene.cells, geometry);
	const { puzzle, stride, size } = geometry.createPuzzle(layout.span);
	window.Penpa.setPuzzle(puzzle);
	puzzle.create_point();

	// reset_frame would replace the mask with a regular hexagon or triangle.
	const indices = indexCellPoints(layout, stride);
	puzzle.centerlist = [...indices.values()];
	shadeEnclosedHoles(puzzle, stride, geometry.centerBlocks);
	fitCanvasToCells(puzzle, size);
	puzzle.make_frameline();
	setResolution(puzzle, pixelRatio);
	puzzle.canvas_size_setting();

	function point(address: Address) {
		const id = indices.get(addressKey(address));
		if (id === undefined) {
			throw new Error('Mark outside Penpa grid.');
		}
		return id;
	}
	return { type: scene.type, puzzle, marks: scene.marks, point };
}
