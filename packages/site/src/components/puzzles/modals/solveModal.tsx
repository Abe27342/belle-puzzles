import type {
	IPuzzlehunt,
	Puzzle,
	Round,
} from '@belle-puzzles/puzzlehunt-model';
import { SingleInputModal, type EditDialogActions } from './singleInputModal';

export function SolveModal({
	puzzleObj,
	puzzlehunt,
	...dialog
}: EditDialogActions & { puzzleObj: Round | Puzzle; puzzlehunt: IPuzzlehunt }) {
	return (
		<SingleInputModal
			title="Solve Puzzle"
			description={`Solve "${puzzleObj.name}"`}
			placeholderText="Answer"
			confirmText="Solve puzzle"
			validateInput={(input) =>
				input ? undefined : 'Enter an answer for this puzzle.'
			}
			processInput={(input) => puzzlehunt.solve(puzzleObj.id, input)}
			{...dialog}
		/>
	);
}
