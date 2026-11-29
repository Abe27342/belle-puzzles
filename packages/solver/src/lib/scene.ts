/**
 * Describes what to draw on a solved square grid without requiring puzzle code
 * to know how a renderer draws it.
 *
 * This is a small, self-contained "visual" representation of the puzzle's solved state.
 * It is designed to be an intermediate format that translates easily to Penpa's diagram representation
 * as well as plain text output.
 *
 * TODO:
 * This representation doesn't currently support marking vertices or exterior edges.
 */
export type FaceTile =
	| { kind: 'blank' }
	| { kind: 'number'; value: number }
	| { kind: 'shade' }
	/**
	 * Split the cell diagonally. `corner` is the right angle of the shaded half:
	 * `NW` shades the upper-left half and leaves the lower-right half empty (◤).
	 */
	| { kind: 'triangle'; corner: 'NW' | 'NE' | 'SW' | 'SE' };

/**
 * Marks refer to cells, not grid vertices. In this 3-column, 2-row scene,
 * `(x, y)` counts columns from the left and rows from the top, both from zero:
 *
 * ```text
 * +-------+-------+-------+
 * | (0,0) | (1,0) | (2,0) |
 * +-------+-------+-------+
 * | (0,1) | (1,1) | (2,1) |
 * +-------+-------+-------+
 * ```
 *
 * A border at `(1,0)` with `side: 'right'` separates `(1,0)` from `(2,0)`;
 * `side: 'bottom'` at the same coordinates separates `(1,0)` from `(1,1)`.
 */
export type SceneMark = {
	x: number;
	y: number;
	layer: 'given' | 'answer';
} & (
	| Exclude<FaceTile, { kind: 'blank' }>
	// Each interior edge is named once, by the cell to its left or above it.
	| { kind: 'border'; side: 'right' | 'bottom' }
);

export interface PuzzleScene {
	/** Number of cell columns. Mark coordinates run from `x = 0` on the left to `faceWidth - 1` on the right. */
	faceWidth: number;
	/** Number of cell rows. Mark coordinates run from `y = 0` at the top to `faceHeight - 1` at the bottom. */
	faceHeight: number;
	marks: SceneMark[];
}

export function tileGlyph(tile: FaceTile): string {
	switch (tile.kind) {
		case 'number':
			return String(tile.value);
		case 'shade':
			return '■';
		case 'blank':
			return '□';
		case 'triangle':
			return { NW: '◤', NE: '◥', SW: '◣', SE: '◢' }[tile.corner];
	}
}

export function numericTile(value: number): FaceTile {
	return { kind: 'number', value };
}
