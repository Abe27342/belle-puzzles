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
			validateInput={(input) =>
				input ? undefined : 'Enter a Google Sheet ID.'
			}
			processInput={(input) =>
				puzzlehunt.augmentWithGoogleSheet(puzzleObj, input)
			}
		/>
	);
};
