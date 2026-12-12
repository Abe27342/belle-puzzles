import * as React from 'react';
import { Card, Button, Dialog } from '../../../fast';
import { ErrorMessage } from '../../errorMessage';
import { IPuzzlehunt, Puzzle, Round } from '@belle-puzzles/puzzlehunt-model';
import type { EditDialogActions } from './singleInputModal';

export interface DeleteModalProps extends EditDialogActions {
	puzzleObj: Round | Puzzle;
	puzzlehunt: IPuzzlehunt;
}

export const DeleteModal: React.FC<DeleteModalProps> = ({
	puzzleObj,
	puzzlehunt,
	close,
	canSubmit,
	submitEdit,
}) => {
	const [error, setError] = React.useState<string>();
	return (
		<Dialog
			modal
			className="modal"
			style={
				{
					'--dialog-width': '480px',
					'--dialog-height': '240px',
				} as any /* these are custom properties on fast components */
			}
		>
			<Card
				style={{ overflow: 'auto' }}
				/* prevent light-dismiss */
				onClick={(event) => event.stopPropagation()}
			>
				<h1>Delete "{puzzleObj.name}"</h1>
				<p>Are you sure you want to delete this {puzzleObj.type}?</p>
				{error && <ErrorMessage>{error}</ErrorMessage>}
				<Button
					appearance={'neutral'}
					style={{
						position: 'fixed',
						bottom: 'var(--card-padding)',
						left: 'var(--card-padding)',
					}}
					onClick={close}
				>
					Cancel
				</Button>
				<Button
					appearance={'accent'}
					style={{
						position: 'fixed',
						bottom: 'var(--card-padding)',
						right: 'var(--card-padding)',
					}}
					onClick={() =>
						setError(submitEdit(() => puzzlehunt.delete(puzzleObj)))
					}
					disabled={!canSubmit}
				>
					Delete
				</Button>
			</Card>
		</Dialog>
	);
};
