import * as React from 'react';
import { v4 as uuid } from 'uuid';
import { Button, Dialog } from '../../../fast';
import './addModal.css';
import { ErrorMessage } from '../../errorMessage';
import {
	getPuzzleCapacityError,
	type IPuzzlehunt,
	type Round,
} from '@belle-puzzles/puzzlehunt-model';
import type { EditDialogActions, InputResult } from './singleInputModal';

export interface AddModalProps extends EditDialogActions {
	puzzlehunt: IPuzzlehunt;
	rounds: readonly Round[];
	destination: { createType: 'puzzle' | 'round'; parentId?: string };
	initialRow?: { name: string; url: string };
}

type PuzzleFormData = {
	name: string;
	url: string;
	key: string;
};

const unavailableParent =
	'The selected parent round no longer exists. Choose another parent or cancel.';

function parentOptions(rounds: readonly Round[]) {
	const options: { id: string; label: string }[] = [];
	function visit(round: Round, label: string) {
		options.push({ id: round.id, label });
		for (const child of round.children) {
			if (child.type === 'round') {
				visit(child, `${label} / ${child.name}`);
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

export const AddModal: React.FC<AddModalProps> = ({
	puzzlehunt,
	rounds,
	destination,
	initialRow,
	close,
	canSubmit,
	submitEdit,
}) => {
	// A sibling moving elsewhere must not silently retarget an open add form.
	const [{ createType, parentId }, setDestination] =
		React.useState(destination);
	const options = React.useMemo(() => parentOptions(rounds), [rounds]);
	const lostParent =
		parentId !== undefined && !options.some(({ id }) => id === parentId);
	const needsParent = createType === 'puzzle' && parentId === undefined;

	const [puzzleData, setPuzzleData] = React.useState<PuzzleFormData[]>(() => [
		{
			key: uuid(),
			name: initialRow?.name ?? '',
			url: initialRow?.url ?? '',
		},
	]);
	const list = React.useRef<HTMLDivElement>(null);
	const nextFocus = React.useRef<string>();
	React.useLayoutEffect(() => {
		if (!nextFocus.current) {
			return;
		}
		list.current
			?.querySelector<HTMLInputElement>(
				`[data-row="${nextFocus.current}"] input`
			)
			?.focus();
		nextFocus.current = undefined;
	}, [puzzleData]);

	const errorId = React.useId();
	const [submitted, setSubmitted] = React.useState(false);
	const [submitError, setSubmitError] = React.useState<string>();
	const missing = puzzleData.some(({ name, url }) => !name || !url);
	const invalidParent = lostParent || submitError === unavailableParent;
	const message = invalidParent
		? unavailableParent
		: submitError ??
		  (submitted && missing
				? 'Enter a name and a URL for every row.'
				: undefined);

	function appendRow() {
		const key = uuid();
		nextFocus.current = key;
		setSubmitError(undefined);
		setPuzzleData((data) => [...data, { key, name: '', url: '' }]);
	}

	function pasteRows(
		event: React.ClipboardEvent<HTMLInputElement>,
		index: number
	) {
		const text = event.clipboardData.getData('text/plain');
		if (!text.includes('\t')) {
			return;
		} // Ordinary text uses the native paste behavior.
		event.preventDefault();
		if (puzzleData[index].name || puzzleData[index].url) {
			setSubmitError(
				'Paste into an empty row so existing entries are kept.'
			);
			return;
		}
		const lines = text.split(/\r\n?|\n/).filter((line) => line.trim());
		const cells = lines.map((line) => line.split('\t'));
		if (!cells.length || cells.some((row) => row.length !== 2)) {
			setSubmitError(
				'Copy two columns, name and URL, then paste into an empty name field.'
			);
			return;
		}
		const rows = cells.map(([name, url], i) => ({
			key: i === 0 ? puzzleData[index].key : uuid(),
			name: name.trim(),
			url: url.trim(),
		}));
		setSubmitError(undefined);
		setPuzzleData((data) => [
			...data.slice(0, index),
			...rows,
			...data.slice(index + 1),
		]);
	}

	function add(): InputResult | void {
		const rows = puzzleData.map(({ name, url }) => ({ name, url }));
		if (createType === 'round' && parentId === undefined) {
			puzzlehunt.addRounds(rows);
			return;
		}
		const currentParent = puzzlehunt.view.rounds.find(
			({ id }) => id === parentId
		);
		if (!currentParent) {
			return {
				type: 'error',
				displayMessage:
					parentId === undefined
						? 'Choose a parent round.'
						: unavailableParent,
			};
		}
		if (createType === 'puzzle') {
			const displayMessage = getPuzzleCapacityError(
				currentParent,
				rows.length
			);
			if (displayMessage) {
				return { type: 'error', displayMessage };
			}
			puzzlehunt.addPuzzles(rows, currentParent);
		} else {
			puzzlehunt.addRounds(rows, currentParent);
		}
	}

	return (
		<Dialog
			modal
			onCancel={close}
			className="modal batch-add-modal"
			aria-label={`Add ${createType}s`}
		>
			<div className="batch-add">
				<header>
					<h1>Add {createType}s</h1>
					<label className="batch-add-parent">
						Parent round
						<select
							className="site-edit-field"
							value={parentId ?? ''}
							required={createType === 'puzzle'}
							aria-invalid={invalidParent || undefined}
							aria-describedby={
								invalidParent ? errorId : undefined
							}
							onChange={(event) => {
								setDestination({
									createType,
									parentId: event.target.value || undefined,
								});
								setSubmitError(undefined);
							}}
						>
							{createType === 'round' ? (
								<option value="">Top level</option>
							) : (
								<option value="" disabled>
									{options.length
										? 'Select a parent round'
										: 'No rounds available'}
								</option>
							)}
							{lostParent && (
								<option value={parentId} disabled>
									Unavailable round
								</option>
							)}
							{options.map(({ id, label }) => (
								<option key={id} value={id}>
									{label}
								</option>
							))}
						</select>
					</label>
				</header>
				<div className="batch-add-list" ref={list}>
					<p className="batch-add-hint">
						Enter one {createType} per row, or paste two spreadsheet
						columns (name and URL) into an empty name field.
					</p>
					{puzzleData.map((row, index) => (
						<div
							className="batch-add-row"
							key={row.key}
							data-row={row.key}
						>
							<span
								className="batch-add-number"
								aria-hidden="true"
							>
								{index + 1}.
							</span>
							{(['name', 'url'] as const).map((field) => {
								const invalid = submitted && !row[field];
								const label = field === 'url' ? 'URL' : 'name';
								return (
									<label
										key={field}
										className={`batch-add-${field}`}
									>
										<span>
											{field === 'url' ? 'URL' : 'Name'}
										</span>
										<input
											className="site-edit-field"
											type={
												field === 'url' ? 'url' : 'text'
											}
											required
											aria-label={`${createType} ${
												index + 1
											} ${label}`}
											aria-invalid={invalid || undefined}
											aria-describedby={
												invalid ? errorId : undefined
											}
											onPaste={
												field === 'name'
													? (event) =>
															pasteRows(
																event,
																index
															)
													: undefined
											}
											placeholder={field}
											value={row[field]}
											onChange={(event) => {
												const value =
													event.target.value;
												setSubmitError(undefined);
												setPuzzleData((data) =>
													data.map((item) =>
														item.key === row.key
															? {
																	...item,
																	[field]:
																		value,
															  }
															: item
													)
												);
											}}
										/>
									</label>
								);
							})}
							{puzzleData.length > 1 && (
								<Button
									className="batch-add-remove"
									aria-label={`Remove ${createType} ${
										index + 1
									}`}
									onClick={() => {
										nextFocus.current = (
											puzzleData[index + 1] ??
											puzzleData[index - 1]
										).key;
										setSubmitError(undefined);
										setPuzzleData((data) =>
											data.filter(
												(item) => item.key !== row.key
											)
										);
									}}
								>
									Remove
								</Button>
							)}
						</div>
					))}
					<Button onClick={appendRow}>Add another row</Button>
				</div>
				<footer>
					{message && (
						<ErrorMessage id={errorId}>{message}</ErrorMessage>
					)}
					<div className="batch-add-actions">
						<Button appearance="neutral" onClick={close}>
							Cancel
						</Button>
						<Button
							appearance="accent"
							onClick={() => {
								setSubmitted(true);
								if (missing) {
									setSubmitError(undefined);
									Array.from(
										list.current.querySelectorAll('input')
									)
										.find((input) => !input.value)
										?.focus();
								} else {
									setSubmitError(submitEdit(add));
								}
							}}
							disabled={
								!canSubmit || needsParent || invalidParent
							}
						>
							{puzzleData.length === 1
								? `Add ${createType}`
								: `Add ${puzzleData.length} ${createType}s`}
						</Button>
					</div>
				</footer>
			</div>
		</Dialog>
	);
};
