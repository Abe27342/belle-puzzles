import * as React from 'react';
import type {
	IPuzzlehunt,
	Puzzle,
	Round,
} from '@belle-puzzles/puzzlehunt-model';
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

type HuntNode = Round | Puzzle;
type EditAction =
	| 'addPuzzle'
	| 'addRound'
	| 'editName'
	| 'editUrl'
	| 'editSheetId'
	| 'delete'
	| 'solve';
type Editor =
	| { kind: 'menu'; node: HuntNode; x: number; y: number }
	| { kind: 'dialog'; node: HuntNode; action: EditAction };

/** Owns editing for both views. A tree row supplies its model node, not a DOM id. */
export function useHuntEditing(
	puzzlehunt: IPuzzlehunt | undefined,
	model?: PuzzlehuntModel
) {
	const [editor, setEditor] = React.useState<Editor>();
	React.useEffect(() => setEditor(undefined), [puzzlehunt]);
	const open = !!editor;
	React.useEffect(() => {
		if (!open) return;
		const dismiss = () => setEditor(undefined);
		const onKeyUp = (event: KeyboardEvent) => {
			if (event.key === 'Escape') dismiss();
		};
		document.addEventListener('click', dismiss);
		document.addEventListener('keyup', onKeyUp);
		return () => {
			document.removeEventListener('click', dismiss);
			document.removeEventListener('keyup', onKeyUp);
		};
	}, [open]);

	function onContextMenu(
		event: React.MouseEvent<HTMLElement>,
		node: HuntNode
	) {
		event.preventDefault();
		event.stopPropagation();
		setEditor({ kind: 'menu', node, x: event.pageX, y: event.pageY });
	}
	const dialog: EditDialogActions = {
		canSubmit: !!puzzlehunt && !model?.isPending,
		close: () => setEditor(undefined),
		submitEdit(edit) {
			if (!puzzlehunt || model?.isPending)
				return 'This hunt is not currently editable.';
			try {
				const result = edit();
				if (result && result.type === 'error')
					return result.displayMessage;
			} catch (error) {
				return error instanceof Error ? error.message : String(error);
			}
			if (model?.failures.length) model.clearFailures();
			dialog.close();
		},
	};
	const overlay =
		!editor || !puzzlehunt ? null : editor.kind === 'menu' ? (
			<Menu
				className="hunt-edit-menu"
				style={{ left: editor.x, top: editor.y }}
			>
				<EditMenuItems
					node={editor.node}
					choose={(action) =>
						setEditor({ kind: 'dialog', node: editor.node, action })
					}
				/>
			</Menu>
		) : (
			<EditDialog
				action={editor.action}
				puzzleObj={editor.node}
				puzzlehunt={puzzlehunt}
				{...dialog}
			/>
		);
	return {
		onContextMenu: dialog.canSubmit ? onContextMenu : undefined,
		overlay,
	};
}

function EditMenuItems({
	node,
	choose,
}: {
	node: HuntNode;
	choose(action: EditAction): void;
}) {
	const open = (action: EditAction) => (event: React.MouseEvent) => {
		event.stopPropagation();
		choose(action);
	};
	return (
		<>
			<MenuItem onClick={open('addPuzzle')}>
				{node.type === 'round'
					? 'Add a puzzle'
					: 'Add a sibling puzzle'}
			</MenuItem>
			{node.type === 'round' && (
				<MenuItem onClick={open('addRound')}>Add a round</MenuItem>
			)}
			<MenuItem onClick={open('editName')}>Change name</MenuItem>
			<MenuItem onClick={open('editUrl')}>Change URL</MenuItem>
			{node.type === 'puzzle' && (
				<MenuItem onClick={open('editSheetId')}>
					Change sheet ID
				</MenuItem>
			)}
			{(node.type === 'puzzle' || !node.children.length) && (
				<MenuItem onClick={open('delete')}>
					Delete this {node.type}
				</MenuItem>
			)}
			{node.type === 'puzzle' && (
				<MenuItem onClick={open('solve')}>Solve</MenuItem>
			)}
		</>
	);
}

function EditDialog({
	action,
	...props
}: EditDialogActions & {
	action: EditAction;
	puzzleObj: HuntNode;
	puzzlehunt: IPuzzlehunt;
}) {
	switch (action) {
		case 'addPuzzle':
		case 'addRound':
			return (
				<AddModal
					{...props}
					createType={action === 'addRound' ? 'round' : 'puzzle'}
				/>
			);
		case 'delete':
			return <DeleteModal {...props} />;
		case 'editName':
			return <EditNameModal {...props} />;
		case 'editUrl':
			return <EditUrlModal {...props} />;
		case 'editSheetId':
			return props.puzzleObj.type === 'puzzle' ? (
				<EditSheetIdModal {...props} puzzleObj={props.puzzleObj} />
			) : null;
		case 'solve':
			return <SolveModal {...props} />;
	}
}
