import type { GridType } from '@belle-puzzles/solver';

export type PuzzleDraft = { text: string; gridType?: GridType };

function gridPrefix(type?: GridType) {
	return !type || type === 'square' ? '#grid=v1.text.' : `#grid=v2.${type}.`;
}

export function encodePuzzleFragment({ text, gridType }: PuzzleDraft) {
	return gridPrefix(gridType) + encodeURIComponent(text);
}

export function decodePuzzleFragment(
	hash: string,
	inputs: readonly { geometry?: GridType }[]
): PuzzleDraft | undefined {
	for (const { geometry } of inputs) {
		const prefix = gridPrefix(geometry);
		if (hash.startsWith(prefix)) {
			return {
				gridType: geometry,
				text: decodeURIComponent(hash.slice(prefix.length)),
			};
		}
	}
}
