import * as React from 'react';
import { v4 as uuid } from 'uuid';
import { Card, Button, Dialog } from '../../../fast';
import { ErrorMessage } from '../../feedback';
import {
	getPuzzleCapacityError,
	type IPuzzlehunt,
	type Puzzle,
	type Round,
} from '@belle-puzzles/puzzlehunt-model';
import type { EditDialogActions, InputResult } from './singleInputModal';

export interface AddModalProps extends EditDialogActions {
	puzzleObj: Round | Puzzle;
	puzzlehunt: IPuzzlehunt;
	rounds: readonly Round[];
	createType: 'puzzle' | 'round';
}

type PuzzleFormData = {
	name: string;
	url: string;
	key: string;
};

export const AddModal: React.FC<AddModalProps> = ({
	puzzleObj,
	puzzlehunt,
	rounds,
	createType,
	close,
	canSubmit,
	submitEdit,
}) => {
	// A sibling moving elsewhere must not silently retarget an open add form.
	const [parentId] = React.useState(
		puzzleObj.type === 'round' ? puzzleObj.id : puzzleObj.parentId
	);
	const parent = rounds.find((round) => round.id === parentId);

	const [puzzleData, setPuzzleData] = React.useState<PuzzleFormData[]>([
		{ key: uuid(), name: '', url: '' },
	]);

	const errorId = React.useId();
	const [submitted, setSubmitted] = React.useState(false);
	const [submitError, setSubmitError] = React.useState<string>();
	const missing = puzzleData.some(({ name, url }) => !name || !url);
	const message =
		submitted && missing ? 'Enter a name and a URL for every row.' : submitError;

	function add(): InputResult | void {
		const rows = puzzleData.map(({ name, url }) => ({ name, url }));
		const currentParent = puzzlehunt.getRound(parentId);
		if (createType === 'puzzle') {
			const displayMessage = getPuzzleCapacityError(
				currentParent,
				rows.length
			);
			if (displayMessage) return { type: 'error', displayMessage };
			puzzlehunt.addPuzzles(rows, currentParent);
		} else {
			puzzlehunt.addRounds(rows, currentParent);
		}
	}

	return (
		<Dialog modal className="modal" aria-label={`Add a ${createType}`}>
			<Card
				style={{ overflow: 'auto' }}
				/* prevent light-dismiss */
				onClick={(event) => event.stopPropagation()}
			>
				<h1>Add a {createType === 'puzzle' ? 'Puzzle' : 'Round'}</h1>
				{parent ? (
					<p>
						Add one or more {createType}s to "{parent.name}".
					</p>
				) : (
					<ErrorMessage>
						This destination round no longer exists. Cancel and
						choose another round.
					</ErrorMessage>
				)}
				<div
					style={{
						display: 'grid',
						columnGap: '10px',
						rowGap: '10px',
						gridTemplateColumns:
							'minmax(0, 200px) minmax(0, 200px) auto',
					}}
				>
					<b style={{ gridColumn: 1 }}>
						{createType === 'puzzle' ? 'Puzzle' : 'Round'} Name
					</b>
					<b style={{ gridColumn: 2 }}>URL</b>
					{puzzleData.map((row, index) => (
						<React.Fragment key={row.key}>
							{(['name', 'url'] as const).map((field) => {
								const invalid = submitted && !row[field];
								const label = field === 'url' ? 'URL' : 'name';
								return (
									<input
										key={field}
										className="site-edit-field"
										type={field === 'url' ? 'url' : 'text'}
										required
										aria-label={`${createType} ${index + 1} ${label}`}
										aria-invalid={invalid || undefined}
										aria-describedby={
											invalid ? errorId : undefined
										}
										style={{
											gridColumn: field === 'name' ? 1 : 2,
										}}
										placeholder={field}
										value={row[field]}
										onChange={(event) => {
											const value = event.target.value;
											setSubmitError(undefined);
											setPuzzleData((data) =>
												data.map((item) =>
													item.key === row.key
														? { ...item, [field]: value }
														: item
												)
											);
										}}
									/>
								);
							})}
							{puzzleData.length > 1 && (
								<Button
									style={{ gridColumn: 3, width: '30px' }}
									onClick={() => {
										setSubmitError(undefined);
										setPuzzleData((data) =>
											data.filter((item) => item.key !== row.key)
										);
									}}
								>
									-
								</Button>
							)}
						</React.Fragment>
					))}
					<Button
						key={'add-more-puzzles'}
						style={{ gridColumn: 3, width: '30px' }}
						onClick={() => {
							setSubmitError(undefined);
							setPuzzleData((data) => [
								...data,
								{ key: uuid(), name: '', url: '' },
							]);
						}}
					>
						+
					</Button>
					<Button
						appearance={'neutral'}
						style={{
							gridColumn: 1,
							gridRow: Math.max(5, puzzleData.length + 3),
						}}
						onClick={close}
					>
						Cancel
					</Button>
					<Button
						appearance={'accent'}
						style={{
							gridColumn: 3,
							gridRow: Math.max(5, puzzleData.length + 3),
						}}
						onClick={() => {
							setSubmitted(true);
							if (!missing) setSubmitError(submitEdit(add));
						}}
						disabled={!canSubmit || !parent}
					>
						Add {`${createType}${puzzleData.length > 1 ? 's' : ''}`}
					</Button>
				</div>
				{message && <ErrorMessage id={errorId}>{message}</ErrorMessage>}
			</Card>
		</Dialog>
	);
};
