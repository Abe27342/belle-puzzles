import type { IPuzzlehunt, Puzzle } from '@belle-puzzles/puzzlehunt-model';

export function puzzleForChannel(
	puzzlehunt: IPuzzlehunt,
	channelId: string
): Puzzle | undefined {
	if (!channelId) {
		return undefined;
	}
	const matches = Array.from(puzzlehunt.puzzles).filter(
		(puzzle) => puzzle.discord?.channelId === channelId
	);
	return matches.length === 1 ? matches[0] : undefined;
}

/**
 * Used by slash commands and card submits.
 * @returns A user-facing message indicating the result of the save operation.
 */
export async function savePuzzleAnswer(
	puzzlehunt: IPuzzlehunt,
	puzzle: Puzzle,
	answer: string | null
): Promise<string> {
	if (!answer?.trim()) {
		return 'Solve requires a non-empty answer.';
	}
	puzzlehunt.solve(puzzle.id, answer);
	await puzzlehunt.flush();
	const confirmation = `Puzzle solved with "${answer}".`;
	return confirmation.length <= 2000 ? confirmation : 'Puzzle solved.';
}

export async function savePuzzleStatus(
	puzzlehunt: IPuzzlehunt,
	puzzle: Puzzle,
	status: string | null
): Promise<string> {
	if (status) {
		puzzlehunt.updateStatus(puzzle, status);
	} else {
		puzzlehunt.clearStatus(puzzle);
	}
	await puzzlehunt.flush();
	return 'Puzzle status updated.';
}
