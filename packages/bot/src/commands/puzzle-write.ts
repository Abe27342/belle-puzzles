import type { IPuzzlehunt, Puzzle } from '@belle-puzzles/puzzlehunt-model';

export function puzzleForChannel(
	puzzlehunt: IPuzzlehunt,
	channelId: string
): Puzzle | undefined {
	for (const puzzle of puzzlehunt.puzzles) {
		if (puzzle.discord?.channelId === channelId) return puzzle;
	}
}

export async function savePuzzleAnswer(
	puzzlehunt: IPuzzlehunt,
	puzzle: Puzzle,
	answer: string | null
): Promise<string> {
	puzzlehunt.solve(puzzle.id, answer);
	await puzzlehunt.flush();
	return `Puzzle solved with "${answer}".`;
}

export async function savePuzzleStatus(
	puzzlehunt: IPuzzlehunt,
	puzzle: Puzzle,
	status: string | null
): Promise<string> {
	if (status) puzzlehunt.updateStatus(puzzle, status);
	else puzzlehunt.clearStatus(puzzle);
	await puzzlehunt.flush();
	return 'Puzzle status updated.';
}
