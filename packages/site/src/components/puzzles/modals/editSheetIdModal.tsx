import * as React from 'react';
import { IPuzzlehunt, Puzzle } from '@belle-puzzles/puzzlehunt-model';
import { SingleInputModal, type EditDialogActions } from './singleInputModal';

export interface EditSheetIdModalProps extends EditDialogActions {
	puzzleObj: Puzzle;
	puzzlehunt: IPuzzlehunt;
}

export const EditSheetIdModal: React.FC<EditSheetIdModalProps> = ({
	puzzleObj,
	puzzlehunt,
	...dialog
}) => {
	return (
		<SingleInputModal
			title={'Change Sheet ID'}
			description={`Enter a new google sheet ID for "${puzzleObj.name}"`}
			placeholderText={`new ${puzzleObj.type} sheet ID`}
			confirmText={'Change Sheet ID'}
			{...dialog}
			processInput={(input) => {
				if (!input) {
					return {
						type: 'error',
						displayMessage: 'Sheet ID must be filled.',
					};
				}

				puzzlehunt.augmentWithGoogleSheet(puzzleObj, input);
				return { type: 'success' };
			}}
		/>
	);
};
