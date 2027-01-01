import type { CartesianGridGraph, Point } from '../graph/index.js';
import type {
	LatticeAddress,
	TriangleRepresentative,
} from '../lattice-address.js';
import { formatDigit } from '../puzzle-numbers.js';

/**
 * Describes what to draw on a solved square grid without requiring puzzle code
 * to know how a renderer draws it.
 *
 * This is a small, self-contained "visual" representation of the puzzle's solved state.
 * It is designed to be an intermediate format that translates easily to Penpa's diagram representation
 * as well as plain text output.
 */
export type FaceTile =
	| { kind: 'blank' }
	/** A straight segment joining opposite edge midpoints of one cell. */
	| { kind: 'bar'; vertical: boolean }
	| { kind: 'number'; value: number; color?: string }
	/** Small clue in the top-left corner, leaving the center free for an answer. */
	| { kind: 'corner-number'; value: number }
	/** Dark clue cell divided diagonally, with sums below and above the diagonal. */
	| { kind: 'kakuro-clue'; down?: number; across?: number }
	| { kind: 'label'; value: string }
	/** Cardinal arrow, optionally accompanied by a numeric clue. */
	| {
			kind: 'arrow';
			direction: 'N' | 'S' | 'E' | 'W';
			value?: number;
	  }
	| {
			kind: 'circle';
			fill: 'black' | 'white';
			value?: number;
			/** Side of the circle carrying a firefly's outgoing beam dot. */
			direction?: 'N' | 'S' | 'E' | 'W';
	  }
	| { kind: 'shade'; color?: string }
	/**
	 * Split the cell diagonally. `corner` is the right angle of the shaded half:
	 * `NW` shades the upper-left half and leaves the lower-right half empty (◤).
	 */
	| { kind: 'triangle'; corner: 'NW' | 'NE' | 'SW' | 'SE' };

/** A clue on a grid vertex or a segment starting at that vertex. */
export type VertexTile =
	| { kind: 'vertex-number'; value: number }
	| {
			kind: 'vertex-line';
			direction: 'right' | 'down' | 'down-right' | 'down-left';
	  };

/** A border along a shared edge or a path across it, anchored at the face to its left or above. */
export type EdgeTile =
	| { kind: 'border'; side: 'right' | 'bottom' }
	| { kind: 'path'; side: 'right' | 'bottom'; double?: boolean };

/**
 * Marks use the displayed grid's doubled coordinates: x increases to the right,
 * y increases downwards, and one cell spans two units on each axis.
 *
 * ```text
 * (0,0)---(1,0)---(2,0)
 *   |               |
 * (0,1)   (1,1)   (2,1)
 *   |               |
 * (0,2)---(1,2)---(2,2)
 * ```
 *
 * Odd/odd points are face centers, even/even points are vertices, and mixed
 * parity points are edge midpoints. A dot can occupy any of these. Borders
 * and paths are anchored at a face center: a right border at (1,1) passes
 * through (2,1), while a right path joins (1,1) to (3,1).
 */
export type SceneMark = {
	x: number;
	y: number;
	layer: 'given' | 'answer';
} & (
	| Exclude<FaceTile, { kind: 'blank' }>
	| VertexTile
	| EdgeTile
	| { kind: 'dot' }
);

export interface CartesianScene {
	type: 'square';
	/** Display cells, including gutters. Cell (x, y) has center (2x + 1, 2y + 1). */
	cells: LatticeAddress[];
	marks: SceneMark[];
}

export function squareScene(
	grid: CartesianGridGraph,
	marks: SceneMark[]
): CartesianScene {
	return {
		type: 'square',
		cells: Array.from(grid.faces(), (face) => face.address),
		marks,
	};
}

/** Face tiles supported by both hexagonal and triangular scenes. */
export type CellTile = Extract<
	FaceTile,
	{ kind: 'number' | 'label' | 'shade' | 'circle' | 'corner-number' }
>;

/** Addresses identify cells by value, independent of their order in the scene. */
export type CellMark<TRepresentative = never> =
	| ({
			at: LatticeAddress<TRepresentative>;
			layer: 'given' | 'answer';
	  } & CellTile)
	| {
			kind: 'cell-border';
			layer: 'given' | 'answer';
			from: LatticeAddress<TRepresentative>;
			to: LatticeAddress<TRepresentative>;
	  }
	| {
			kind: 'cell-path';
			layer: 'answer';
			from: LatticeAddress<TRepresentative>;
			to: LatticeAddress<TRepresentative>;
	  }
	| {
			kind: 'cell-side';
			layer: 'answer';
			at: LatticeAddress<TRepresentative>;
			/** Zero-based index in the face's incidentEdges() order. */
			side: number;
	  };

export interface HexagonalScene {
	type: 'hexagonal';
	cells: LatticeAddress[];
	marks: CellMark[];
}

export interface TriangularScene {
	type: 'triangular';
	cells: LatticeAddress<TriangleRepresentative>[];
	marks: CellMark<TriangleRepresentative>[];
}

export type PuzzleScene = CartesianScene | HexagonalScene | TriangularScene;

export function tileGlyph(tile: FaceTile): string {
	switch (tile.kind) {
		case 'bar':
			return tile.vertical ? '|' : '-';
		case 'number':
		case 'corner-number':
			return String(tile.value);
		case 'kakuro-clue': {
			if (tile.down !== undefined && tile.across !== undefined) {
				return `[${tile.down}\\${tile.across}]`;
			}
			const sum = tile.down ?? tile.across;
			return sum === undefined ? '#' : formatDigit(sum);
		}
		case 'label':
			return tile.value;
		case 'arrow':
			return `${tile.value ?? ''}${
				{ N: '↑', S: '↓', W: '←', E: '→' }[tile.direction]
			}`;
		case 'circle':
			return tile.value === undefined
				? tile.fill === 'black'
					? '●'
					: '○'
				: String(tile.value);
		case 'shade':
			return '■';
		case 'blank':
			return '□';
		case 'triangle':
			return { NW: '◤', NE: '◥', SW: '◣', SE: '◢' }[tile.corner];
	}
}

export function numericTile(
	value: number
): Extract<FaceTile, { kind: 'number' }> {
	return { kind: 'number', value };
}

export function givenAt(
	[x, y]: Point,
	tile: Exclude<FaceTile, { kind: 'blank' }>
): SceneMark {
	return { ...tile, x, y, layer: 'given' };
}
