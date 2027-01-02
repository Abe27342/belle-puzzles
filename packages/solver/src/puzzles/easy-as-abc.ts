import { registerPuzzle } from '../catalog.js';
import {
	FourSidedPuzzle,
	parseFourSides,
} from '../lib/grid/four-sided-clues.js';
import type { Arith, ContextExtended } from '../lib/index.js';

export class EasyAsABCPuzzle extends FourSidedPuzzle {
	static readonly example = `
.ABCAA.
A.....C
B.....A
C.....B
A.....C
A.....C
.CABCC.
`.trim();

	static {
		registerPuzzle({
			name: 'Easy as ABC',
			instructions:
				'Frame a square grid with the first letter seen from each side, skipping blanks. Use dots for missing clues and corners. Each row and column contains each letter once. Interior letters are givens. To replace ABC, put the alphabet (e.g. [ABCD]) in the top-left corner.',
			parser: EasyAsABCPuzzle,
		});
	}

	static fromText(text: string) {
		return new EasyAsABCPuzzle(parseFourSides(text, true));
	}

	protected constrainLine(
		context: ContextExtended<string>,
		cells: Arith<string>[],
		value: number
	) {
		const first = cells.reduceRight((next, cell) =>
			context.If(cell.eq(0), next, cell)
		);
		context.solver.add(first.eq(value));
	}
}
