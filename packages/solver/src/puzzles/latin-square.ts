import { registerPuzzle } from '../catalog.js';
import { LatinPuzzle } from '../lib/grid/latin-model.js';
import { parseFaceClues, parseNumber } from '../lib/index.js';

export class LatinSquarePuzzle extends LatinPuzzle {
	static readonly example = `
1.3.
.34.
3..2
..2.
`.trim();

	static {
		registerPuzzle({
			name: 'Latin Square',
			instructions:
				'Enter a square grid with givens from 1 to the side length and dots for unknowns. Each number occurs once per row and column.',
			parser: LatinSquarePuzzle,
		});
	}

	static fromText(text: string) {
		const { board, givens } = parseFaceClues(text, ([token], coord) =>
			parseNumber(token, coord)
		);
		return new LatinSquarePuzzle(board, givens);
	}
}
