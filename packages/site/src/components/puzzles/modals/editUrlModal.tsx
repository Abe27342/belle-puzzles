import * as React from 'react';
import { IPuzzlehunt, Puzzle, Round } from '@belle-puzzles/puzzlehunt-model';
import { SingleInputModal, type EditDialogActions } from './singleInputModal';

export interface EditUrlModalProps extends EditDialogActions {
	puzzleObj: Puzzle | Round;
	puzzlehunt: IPuzzlehunt;
}

export const EditUrlModal: React.FC<EditUrlModalProps> = ({
	puzzleObj,
	puzzlehunt,
	...dialog
}) => {
	return (
		<SingleInputModal
			title={`Change ${puzzleObj.type} URL`}
			description={`Enter a new URL for "${puzzleObj.name}"`}
			placeholderText={`new ${puzzleObj.type} URL`}
			confirmText={'Change URL'}
			{...dialog}
			validateInput={(input) => {
				try {
					new URL(input);
				} catch {
					return 'Enter a full URL, for example https://example.com/puzzle.';
				}
			}}
			processInput={(input) => puzzlehunt.changeUrl(puzzleObj, input)}
		/>
	);
};
