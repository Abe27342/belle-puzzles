import { registerPuzzle } from '../catalog.js';
import { FourSidedPuzzle } from '../lib/grid/four-sided-clues.js';
import { frameInstructions } from '../lib/grid/framed-grid.js';
import type { Arith, ContextExtended } from '../lib/index.js';

export class SkyscrapersPuzzle extends FourSidedPuzzle {
	static readonly example = `
  4321
 +----+
4|....|1
3|....|2
2|....|2
1|....|2
 +----+
  1222
`.trim();

	static {
		registerPuzzle({
			name: 'Skyscrapers',
			instructions: `${frameInstructions} Enter visibility counts outside the frame. Each row and column contains heights 1 through the side length. Interior numbers are given heights.`,
			parser: SkyscrapersPuzzle,
		});
	}

	static fromText(text: string) {
		return new SkyscrapersPuzzle(text);
	}

	protected addSightLineConstraints(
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
