import { registerPuzzle } from '../catalog.js';
import { FourSidedPuzzle } from '../lib/grid/four-sided-clues.js';
import { frameInstructions } from '../lib/grid/framed-grid.js';
import type { Arith, ContextExtended } from '../lib/index.js';

export class EasyAsABCPuzzle extends FourSidedPuzzle {
	static readonly example = `
  ABCAA
 +-----+
A|.....|C
B|.....|A
C|.....|B
A|.....|C
A|.....|C
 +-----+
  CABCC
`.trim();

	static {
		registerPuzzle({
			name: 'Easy as ABC',
			instructions: `${frameInstructions} Give the first letter seen from each side, skipping blanks. Each row and column contains each letter once. Interior letters are givens. To replace ABC, add a first line such as Alphabet: ABCD.`,
			parser: EasyAsABCPuzzle,
		});
	}

	static fromText(text: string) {
		const header = /^Alphabet:[ \t]*([A-Z]+)[ \t]*\r?\n/i.exec(text.trim());
		if (!header) {
			return new EasyAsABCPuzzle(text, 'ABC');
		}
		const alphabet = header[1];
		if (
			!/^[A-Z]+$/.test(alphabet) ||
			new Set(alphabet).size !== alphabet.length
		) {
			throw new Error(
				'Expected distinct uppercase letters in the alphabet.'
			);
		}
		return new EasyAsABCPuzzle(
			text.trim().slice(header[0].length),
			alphabet
		);
	}

	protected addSightLineConstraints(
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
