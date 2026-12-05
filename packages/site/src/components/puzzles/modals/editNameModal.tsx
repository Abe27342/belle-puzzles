import * as React from 'react';
import { IPuzzlehunt, Puzzle, Round } from '@belle-puzzles/puzzlehunt-model';
import { SingleInputModal, type EditDialogActions } from './singleInputModal';

export interface EditNameModalProps extends EditDialogActions {
	puzzleObj: Round | Puzzle;
	puzzlehunt: IPuzzlehunt;
}

export const EditNameModal: React.FC<EditNameModalProps> = ({
	puzzleObj,
	puzzlehunt,
	...dialog
}) => {
	return (
		<SingleInputModal
			title={'Change Name'}
			description={`Enter a new name for "${puzzleObj.name}"`}
			placeholderText={`new ${puzzleObj.type} name`}
			confirmText={'Change Name'}
			{...dialog}
			processInput={(input) => {
				if (!input) {
					return {
						type: 'error',
						displayMessage: 'Name must be filled.',
					};
				}

				puzzlehunt.changeName(puzzleObj, input);
				return { type: 'success' };
			}}
		/>
	);
};
