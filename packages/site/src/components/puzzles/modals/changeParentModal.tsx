import * as React from 'react';
import {
	getPuzzleCapacityError,
	type IPuzzlehunt,
	type Puzzle,
	type Round,
} from '@belle-puzzles/puzzlehunt-model';
import { Button, Card, Dialog } from '../../../fast';
import { ErrorMessage } from '../../errorMessage';
import type { EditDialogActions, InputResult } from './singleInputModal';

type Destination = { value: string; label: string; parent?: Round };

function destinations(rounds: readonly Round[], node: Puzzle | Round) {
	const options: Destination[] = [];
	if (node.type === 'round' && node.parentId !== undefined) {
		options.push({ value: 'top-level', label: 'Top level' });
	}
	function visit(round: Round, path: string) {
		if (round.id === node.id) {
			return;
		} // Exclude the whole moving subtree.
		if (round.id !== node.parentId) {
			options.push({ value: round.id, label: path, parent: round });
		}
		for (const child of round.children) {
			if (child.type === 'round') {
				visit(child, `${path} / ${child.name}`);
			}
		}
	}
	for (const round of rounds) {
		if (round.parentId === undefined) {
			visit(round, round.name);
		}
	}
	return options;
}

export function ChangeParentModal({
	puzzleObj,
	rounds,
	puzzlehunt,
	canSubmit,
	submitEdit,
	close,
}: EditDialogActions & {
	puzzleObj: Round | Puzzle;
	rounds: readonly Round[];
	puzzlehunt: IPuzzlehunt;
}) {
	const [selection, setSelection] = React.useState('');
	const [error, setError] = React.useState<string>();
	const errorId = React.useId();
	const [targetInvalid, setTargetInvalid] = React.useState(false);
	const options = destinations(rounds, puzzleObj);
	const selected = options.find((option) => option.value === selection);
	const lostTarget = !!selection && !selected;
	const message = lostTarget
		? 'The selected destination is no longer available. Choose another round or cancel.'
		: error;

	function move(): InputResult | void {
		const view = puzzlehunt.view;
		const node = (
			puzzleObj.type === 'round' ? view.rounds : view.puzzles
		).find((candidate) => candidate.id === puzzleObj.id);
		if (!node) {
			return {
				type: 'error',
				displayMessage: 'This item no longer exists.',
			};
		}
		const target = destinations(view.rounds, node).find(
			(option) => option.value === selection
		);
		if (!target) {
			setTargetInvalid(true);
			return {
				type: 'error',
				displayMessage: 'Choose an available destination.',
			};
		}
		if (node.type === 'puzzle') {
			const displayMessage = getPuzzleCapacityError(target.parent, 1);
			if (displayMessage) {
				setTargetInvalid(true);
				return { type: 'error', displayMessage };
			}
		}
		puzzlehunt.move(node, target.parent);
	}
	return (
		<Dialog
			modal
			className="modal change-parent-modal"
			aria-label="Change parent"
		>
			<Card
				style={{ overflow: 'auto' }}
				onClick={(event) => event.stopPropagation()}
			>
				<h1>Change parent</h1>
				<p>Choose a new parent for “{puzzleObj.name}”.</p>
				<label>
					Destination round
					<select
						value={selected?.value ?? ''}
						className="site-edit-field"
						aria-invalid={lostTarget || targetInvalid || undefined}
						aria-describedby={
							lostTarget || targetInvalid ? errorId : undefined
						}
						disabled={!options.length || !canSubmit}
						onChange={(event) => {
							setSelection(event.target.value);
							setTargetInvalid(false);
							setError(undefined);
						}}
					>
						<option value="" disabled>
							{options.length
								? 'Select a destination'
								: 'No destinations available'}
						</option>
						{options.map(({ value, label }) => (
							<option key={value} value={value}>
								{label}
							</option>
						))}
					</select>
				</label>
				{message && <ErrorMessage id={errorId}>{message}</ErrorMessage>}
				<p>
					<Button appearance="neutral" onClick={close}>
						Cancel
					</Button>{' '}
					<Button
						appearance="accent"
						disabled={!selected || !canSubmit}
						onClick={() => {
							setTargetInvalid(false);
							setError(submitEdit(move));
						}}
					>
						Move
					</Button>
				</p>
			</Card>
		</Dialog>
	);
}
