import * as React from 'react';
import type {
	IPuzzlehunt,
	Puzzle,
	PuzzlehuntView,
	Round,
} from '@belle-puzzles/puzzlehunt-model';
import type { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import {
	HuntRowMenu,
	MenuButton,
	RowActions,
	type RowMenuAnchor,
} from './huntRowMenu';
import {
	AddModal,
	ChangeParentModal,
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
	| 'changeParent'
	| 'editName'
	| 'editUrl'
	| 'editSheetId'
	| 'delete'
	| 'solve';
type Editor =
	| { kind: 'rootRound'; anchor: RowMenuAnchor; node?: never }
	| { kind: 'actions' | 'manage'; node: HuntNode; anchor: RowMenuAnchor }
	| {
			kind: 'dialog';
			node: HuntNode;
			anchor: RowMenuAnchor;
			action: EditAction;
	  };

/** Owns editing for both views. A tree row supplies its model node, not a DOM id. */
export function useHuntEditing(
	puzzlehunt: IPuzzlehunt,
	snapshot: PuzzlehuntView,
	model?: PuzzlehuntModel
) {
	const [editor, setEditor] = React.useState<Editor>();
	React.useEffect(() => setEditor(undefined), [puzzlehunt]);
	const target = editor?.node;
	const node =
		target &&
		(target.type === 'round' ? snapshot.rounds : snapshot.puzzles).find(
			(candidate) => candidate.id === target.id
		);
	const isRootRound = editor?.kind === 'rootRound';
	const trigger = editor?.anchor.trigger;
	const focusAfterClose = React.useRef<HTMLElement>();
	const close = React.useCallback(() => {
		focusAfterClose.current = trigger;
		setEditor(undefined);
	}, [trigger]);
	React.useLayoutEffect(() => {
		// The FAST dialog traps focus until React removes it.
		if (!editor && focusAfterClose.current) {
			focusAfterClose.current.focus();
			focusAfterClose.current = undefined;
		}
	}, [editor]);
	React.useEffect(() => {
		if (!trigger) return;
		if ((!isRootRound && !node) || !trigger.isConnected) {
			setEditor(undefined);
			return;
		}
		const dismiss = () => setEditor(undefined);
		const onKeyUp = (event: KeyboardEvent) => {
			if (event.key === 'Escape') close();
		};
		document.addEventListener('click', dismiss);
		document.addEventListener('keyup', onKeyUp);
		return () => {
			document.removeEventListener('click', dismiss);
			document.removeEventListener('keyup', onKeyUp);
		};
	}, [trigger, node, isRootRound, close]);

	function openMenu(node: HuntNode, anchor: RowMenuAnchor) {
		setEditor((current) =>
			current?.anchor.trigger === anchor.trigger && !anchor.point
				? undefined
				: { kind: anchor.point ? 'manage' : 'actions', node, anchor }
		);
	}
	const dialog: EditDialogActions = {
		canSubmit: !model?.isPending,
		close,
		submitEdit(edit) {
			if (model?.isPending) return 'This hunt is not currently editable.';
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
	function choose(action: EditAction) {
		if (editor && node && dialog.canSubmit)
			setEditor({ ...editor, kind: 'dialog', node, action });
	}
	const overlay = isRootRound ? (
		<AddModal
			puzzlehunt={puzzlehunt}
			rounds={snapshot.rounds}
			destination={{ createType: 'round' }}
			{...dialog}
		/>
	) : !node || !editor ? null : editor.kind === 'dialog' ? (
		<EditDialog
			action={editor.action}
			puzzleObj={node}
			puzzlehunt={puzzlehunt}
			rounds={snapshot.rounds}
			{...dialog}
		/>
	) : (
		<HuntRowMenu
			key={editor.kind}
			anchor={editor.anchor}
			label={`${editor.kind === 'manage' ? 'Manage' : 'Actions for'} ${
				node.name
			}`}
			onLeave={() => setEditor(undefined)}
		>
			{editor.kind === 'actions' ? (
				<RowActions
					node={node}
					guildId={puzzlehunt.guildId}
					canEdit={dialog.canSubmit}
					close={close}
					solve={() => choose('solve')}
					manage={() =>
						dialog.canSubmit &&
						setEditor({ ...editor, kind: 'manage' })
					}
				/>
			) : (
				<>
					{!editor.anchor.point && (
						<MenuButton
							onClick={() =>
								setEditor({ ...editor, kind: 'actions' })
							}
						>
							Back
						</MenuButton>
					)}
					<EditMenuItems node={node} choose={choose} />
				</>
			)}
		</HuntRowMenu>
	);
	return {
		openMenu,
		openRootRound(trigger: HTMLElement) {
			if (dialog.canSubmit)
				setEditor({ kind: 'rootRound', anchor: { trigger } });
		},
		openSolve(node: Puzzle, trigger: HTMLElement) {
			if (dialog.canSubmit)
				setEditor({
					kind: 'dialog',
					action: 'solve',
					node,
					anchor: { trigger },
				});
		},
		menuNodeId:
			editor?.kind === 'actions' || editor?.kind === 'manage'
				? node?.id
				: undefined,
		canEdit: dialog.canSubmit,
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
	const open = (action: EditAction) => () => choose(action);
	return (
		<>
			<MenuButton onClick={open('addPuzzle')}>
				{node.type === 'round'
					? 'Add a puzzle'
					: 'Add a sibling puzzle'}
			</MenuButton>
			{node.type === 'round' && (
				<MenuButton onClick={open('addRound')}>Add a round</MenuButton>
			)}
			<MenuButton onClick={open('editName')}>Change name</MenuButton>
			<MenuButton onClick={open('changeParent')}>
				Change parent
			</MenuButton>
			<MenuButton onClick={open('editUrl')}>Change URL</MenuButton>
			{node.type === 'puzzle' && (
				<MenuButton onClick={open('editSheetId')}>
					Change sheet ID
				</MenuButton>
			)}
			{(node.type === 'puzzle' || !node.children.length) && (
				<MenuButton onClick={open('delete')}>
					Delete this {node.type}
				</MenuButton>
			)}
			{node.type === 'puzzle' && (
				<MenuButton onClick={open('solve')}>Solve</MenuButton>
			)}
		</>
	);
}

function EditDialog({
	action,
	rounds,
	...props
}: EditDialogActions & {
	action: EditAction;
	rounds: readonly Round[];
	puzzleObj: HuntNode;
	puzzlehunt: IPuzzlehunt;
}) {
	switch (action) {
		case 'addPuzzle':
		case 'addRound':
			return (
				<AddModal
					puzzlehunt={props.puzzlehunt}
					canSubmit={props.canSubmit}
					close={props.close}
					submitEdit={props.submitEdit}
					rounds={rounds}
					destination={{
						createType: action === 'addRound' ? 'round' : 'puzzle',
						parentId:
							props.puzzleObj.type === 'round'
								? props.puzzleObj.id
								: props.puzzleObj.parentId,
					}}
				/>
			);
		case 'changeParent':
			return <ChangeParentModal {...props} rounds={rounds} />;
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
