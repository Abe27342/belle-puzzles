import { registerPuzzle } from '../catalog.js';
import {
	FourSidedPuzzle,
	parseFourSides,
} from '../lib/grid/four-sided-clues.js';
import type { Arith, ContextExtended } from '../lib/index.js';

export class SkyscrapersPuzzle extends FourSidedPuzzle {
	static readonly example = `
.4321.
4....1
3....2
2....2
1....2
.1222.
`.trim();

	static {
		registerPuzzle({
			name: 'Skyscrapers',
			instructions:
				'Surround a square grid with one layer of visibility counts. Use dots for corners and missing clues. Each row and column contains heights 1 through the side length. Interior numbers are given heights.',
			parser: SkyscrapersPuzzle,
		});
	}

	static fromText(text: string) {
		return new SkyscrapersPuzzle(parseFourSides(text));
	}

	protected constrainLine(
		context: ContextExtended<string>,
		cells: Arith<string>[],
		value: number
	) {
		const visible = cells.map((cell, i) =>
			context.All(cells.slice(0, i).map((previous) => previous.lt(cell)))
		);
		context.solver.add(context.Exactly(visible, value));
	}
}
