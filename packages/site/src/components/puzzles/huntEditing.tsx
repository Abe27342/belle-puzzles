import * as React from 'react';
import type { IPuzzlehunt, Puzzle, Round } from '@belle-puzzles/puzzlehunt-model';
import type { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import { Menu, MenuItem } from '../../fast';
import {
	AddModal,
	DeleteModal,
	EditNameModal,
	EditSheetIdModal,
	EditUrlModal,
} from './modals';
import type { EditDialogActions } from './modals/singleInputModal';
import { SolveModal } from './modals/solveModal';

export function useEditingUI(
	puzzlehunt: IPuzzlehunt,
	canEdit: () => boolean,
	httpModel?: PuzzlehuntModel
): {
	onContextMenu: React.MouseEventHandler<HTMLElement>;
	ui: JSX.Element | undefined;
} {
	const [anchorPoint, setAnchorPoint] = React.useState({ x: 0, y: 0 });
	const [showMenu, setShowMenu] = React.useState(false);
	const [showModal, setShowModal] = React.useState(false);
	const [puzzleObj, setPuzzleObj] = React.useState<
		Round | Puzzle | undefined
	>(undefined);
	const [modalArgs, setModalArgs] = React.useState<ModalSpec | undefined>(
		undefined
	);
	React.useEffect(() => {
		setShowMenu(false);
		setShowModal(false);
		setModalArgs(undefined);
	}, [puzzlehunt]);

	const onContextMenu: React.MouseEventHandler<HTMLElement> =
		React.useCallback(
			(event) => {
				const target = event.target as HTMLElement;
				const tryGetPuzzleObj = (
					node: HTMLElement
				): Puzzle | Round | undefined => {
					const [, type, strId] =
						node.id.match(/^(puzzle|round)-obj-(.+)$/) ?? [];
					if (strId) {
						return type === 'round'
							? puzzlehunt.getRound(strId)
							: puzzlehunt.getPuzzle(strId);
					}
					return undefined;
				};

				let puzzleObj = tryGetPuzzleObj(target);
				if (puzzleObj === undefined) {
					if (target.matches('p')) {
						let current = target;
						while (
							current !== undefined &&
							tryGetPuzzleObj(current) === undefined
						) {
							current = current.parentElement;
						}
						puzzleObj = tryGetPuzzleObj(current);
					}
				}

				if (puzzleObj) {
					setPuzzleObj(puzzleObj);
					setAnchorPoint({ x: event.pageX, y: event.pageY });
					setShowMenu(true);
					event.preventDefault();
				}
			},
			[puzzlehunt]
		);

	React.useEffect(() => {
		const onClick = (event: MouseEvent) => {
			if (showMenu) {
				setShowMenu(false);
			} else if (showModal) {
				setShowModal(false);
			}
		};
		const onKeyUp = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setShowMenu(false);
				setShowModal(false);
			}
		};

		window.document.addEventListener('keyup', onKeyUp);
		window.document.addEventListener('click', onClick);
		return () => {
			window.document.removeEventListener('keyup', onKeyUp);
			window.document.removeEventListener('click', onClick);
		};
	}, [showMenu, showModal]);

	const openModal = React.useCallback(
		(event: React.MouseEvent, args: ModalSpec) => {
			setShowMenu(false);
			setShowModal(true);
			setModalArgs(args);
			event.stopPropagation();
		},
		[]
	);

	const dialog: EditDialogActions = {
		canSubmit: canEdit(),
		close() {
			setShowModal(false);
			setModalArgs(undefined);
		},
		submitEdit(edit) {
			if (!canEdit()) return 'This hunt is not currently editable.';
			try {
				const result = edit();
				if (result && result.type === 'error')
					return result.displayMessage;
			} catch (error) {
				return error instanceof Error ? error.message : String(error);
			}
			if (httpModel?.failures.length) httpModel.clearFailures();
			dialog.close();
		},
	};
	let ui: JSX.Element | undefined;
	if (showMenu) {
		ui = (
			<PuzzlePageMenu
				puzzleObj={puzzleObj}
				puzzlehunt={puzzlehunt}
				pageX={anchorPoint.x}
				pageY={anchorPoint.y}
				openModal={openModal}
			/>
		);
	} else if (showModal) {
		if (modalArgs.modalType === 'add') {
			ui = (
				<AddModal
					puzzleObj={puzzleObj}
					puzzlehunt={puzzlehunt}
					createType={modalArgs.createType}
					{...dialog}
				/>
			);
		} else if (modalArgs.modalType === 'delete') {
			ui = (
				<DeleteModal
					puzzleObj={puzzleObj}
					puzzlehunt={puzzlehunt}
					{...dialog}
				/>
			);
		} else if (modalArgs.modalType === 'editName') {
			ui = (
				<EditNameModal
					puzzleObj={puzzleObj}
					puzzlehunt={puzzlehunt}
					{...dialog}
				/>
			);
		} else if (modalArgs.modalType === 'editUrl') {
			ui = (
				<EditUrlModal
					puzzleObj={puzzleObj}
					puzzlehunt={puzzlehunt}
					{...dialog}
				/>
			);
		} else if (modalArgs.modalType === 'solve') {
			ui = (
				<SolveModal
					puzzleObj={puzzleObj}
					puzzlehunt={puzzlehunt}
					{...dialog}
				/>
			);
		} else if (
			modalArgs.modalType === 'editSheetId' &&
			puzzleObj.type === 'puzzle'
		) {
			ui = (
				<EditSheetIdModal
					puzzleObj={puzzleObj}
					puzzlehunt={puzzlehunt}
					{...dialog}
				/>
			);
		}
	}

	return { onContextMenu, ui };
}

type ModalSpec =
	| {
			modalType: 'add';
			createType: 'puzzle' | 'round';
	  }
	| {
			modalType: 'editName';
	  }
	| { modalType: 'editUrl' }
	| {
			modalType: 'editSheetId';
	  }
	| {
			modalType: 'delete';
	  }
	| {
			modalType: 'solve';
	  };

interface PuzzlePageMenu {
	puzzleObj: Round | Puzzle;
	puzzlehunt: IPuzzlehunt;
	pageX: number;
	pageY: number;
	openModal: (event: React.MouseEvent, args: ModalSpec) => void;
}

const PuzzlePageMenu: React.FC<PuzzlePageMenu> = ({
	pageX,
	pageY,
	puzzleObj,
	openModal,
}) => {
	return (
		<Menu style={{ position: 'absolute', left: pageX, top: pageY }}>
			{puzzleObj.type === 'round' && (
				<>
					<MenuItem
						onClick={(event) =>
							openModal(event, {
								modalType: 'add',
								createType: 'puzzle',
							})
						}
					>
						Add a puzzle
					</MenuItem>
					<MenuItem
						onClick={(event) =>
							openModal(event, {
								modalType: 'add',
								createType: 'round',
							})
						}
					>
						Add a round
					</MenuItem>
				</>
			)}
			{puzzleObj.type === 'puzzle' && (
				<MenuItem
					onClick={(event) =>
						openModal(event, {
							modalType: 'add',
							createType: 'puzzle',
						})
					}
				>
					Add a sibling puzzle
				</MenuItem>
			)}
			<MenuItem
				onClick={(event) => openModal(event, { modalType: 'editName' })}
			>
				Change name
			</MenuItem>
			<MenuItem
				onClick={(event) => openModal(event, { modalType: 'editUrl' })}
			>
				Change URL
			</MenuItem>
			{puzzleObj.type === 'puzzle' && (
				<MenuItem
					onClick={(event) =>
						openModal(event, { modalType: 'editSheetId' })
					}
				>
					Change sheet ID
				</MenuItem>
			)}
			{(puzzleObj.type === 'puzzle' ||
				(puzzleObj.type === 'round' &&
					puzzleObj.children.length === 0)) && (
				<MenuItem
					onClick={(event) =>
						openModal(event, { modalType: 'delete' })
					}
				>
					Delete this {puzzleObj.type}
				</MenuItem>
			)}
			{puzzleObj.type === 'puzzle' && (
				<MenuItem
					onClick={(event) =>
						openModal(event, { modalType: 'solve' })
					}
				>
					Solve
				</MenuItem>
			)}
		</Menu>
	);
};
