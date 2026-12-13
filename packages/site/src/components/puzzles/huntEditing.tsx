import * as React from 'react';
import type { CompanionDraft } from '@belle-puzzles/extension/protocol';
import type {
	IPuzzlehunt,
	Puzzle,
	PuzzlehuntView,
	Round,
} from '@belle-puzzles/puzzlehunt-model';
import { useHuntSession } from './huntSession';
import { useCompanionBridge } from './useCompanionBridge';
import {
	HuntRowMenu,
	MenuButton,
	MenuSection,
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
	| {
			kind: 'draft';
			draft: CompanionDraft;
			key: number;
			anchor?: never;
			node?: never;
	  }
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
	snapshot: PuzzlehuntView
) {
	const { postgresModel: model, getAuthenticatedOwner } = useHuntSession();
	const [editor, renderEditor] = React.useState<Editor>();
	// Requests are synchronous. Reserve the editor immediately, before React
	// renders it, so a second draft cannot replace the first.
	const active = React.useRef<Editor>();
	const setEditor = React.useCallback((next?: Editor) => {
		active.current = next;
		renderEditor(next);
	}, []);
	const draftKey = React.useRef(0);
	const openDraft = React.useCallback(
		(draft: CompanionDraft) => {
			if (active.current) {
				return false;
			}
			setEditor({ kind: 'draft', draft, key: ++draftKey.current });
			return true;
		},
		[setEditor]
	);
	useCompanionBridge(model, getAuthenticatedOwner, openDraft);
	const target = editor?.node;
	const node =
		target &&
		(target.type === 'round' ? snapshot.rounds : snapshot.puzzles).find(
			(candidate) => candidate.id === target.id
		);
	const isRootRound = editor?.kind === 'rootRound';
	const isMenu = editor?.kind === 'actions' || editor?.kind === 'manage';
	const isDraft = editor?.kind === 'draft';
	const trigger = editor?.anchor?.trigger;
	const focusAfterClose = React.useRef<HTMLElement>();
	const close = React.useCallback(() => {
		if (active.current !== editor) {
			return;
		}
		focusAfterClose.current = trigger;
		setEditor(undefined);
	}, [editor, trigger, setEditor]);
	React.useLayoutEffect(() => {
		// The FAST dialog traps focus until React removes it.
		if (!editor && focusAfterClose.current) {
			focusAfterClose.current.focus();
			focusAfterClose.current = undefined;
		}
	}, [editor]);
	React.useEffect(() => {
		if (!trigger) {
			return;
		}
		if ((!isRootRound && !node) || !trigger.isConnected) {
			setEditor(undefined);
			return;
		}
		// FAST dialogs handle Escape and clicks on their own backdrop.
		if (!isMenu) {
			return;
		}
		const dismiss = () => {
			if (active.current === editor) {
				setEditor(undefined);
			}
		};
		const onKeyUp = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				close();
			}
		};
		document.addEventListener('click', dismiss);
		document.addEventListener('keyup', onKeyUp);
		return () => {
			document.removeEventListener('click', dismiss);
			document.removeEventListener('keyup', onKeyUp);
		};
	}, [trigger, node, isRootRound, isMenu, editor, close, setEditor]);

	function openMenu(node: HuntNode, anchor: RowMenuAnchor) {
		const current = active.current;
		if (
			current &&
			current.kind !== 'actions' &&
			current.kind !== 'manage'
		) {
			return;
		}
		setEditor(
			current?.anchor.trigger === anchor.trigger && !anchor.point
				? undefined
				: { kind: anchor.point ? 'manage' : 'actions', node, anchor }
		);
	}
	const dialog: EditDialogActions = {
		canSubmit: !model?.isPending,
		close,
		submitEdit(edit) {
			if (
				active.current !== editor ||
				model?.isPending ||
				(isDraft && !getAuthenticatedOwner?.())
			) {
				return 'This hunt is not currently editable.';
			}
			try {
				const result = edit();
				if (result && result.type === 'error') {
					return result.displayMessage;
				}
			} catch (error) {
				return error instanceof Error ? error.message : String(error);
			}
			if (model?.failures.length) {
				model.clearFailures();
			}
			dialog.close();
		},
	};
	function choose(action: EditAction) {
		if (
			editor === active.current &&
			(editor?.kind === 'actions' || editor?.kind === 'manage') &&
			node &&
			dialog.canSubmit
		) {
			setEditor({ anchor: editor.anchor, kind: 'dialog', node, action });
		}
	}
	const overlay =
		isDraft || isRootRound ? (
			<AddModal
				key={isDraft ? editor.key : 'root'}
				puzzlehunt={puzzlehunt}
				rounds={snapshot.rounds}
				destination={{
					createType: isDraft ? editor.draft.createType : 'round',
				}}
				initialRow={isDraft ? editor.draft : undefined}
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
				firstSection={
					editor.kind === 'actions'
						? 'Open...'
						: editor.anchor.point
						? 'Add...'
						: undefined
				}
				label={`${
					editor.kind === 'manage' ? 'Manage' : 'Actions for'
				} ${node.name}`}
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
								icon="back"
								onClick={() =>
									setEditor({ ...editor, kind: 'actions' })
								}
							>
								Back
							</MenuButton>
						)}
						{!editor.anchor.point && (
							<MenuSection>Add...</MenuSection>
						)}
						<EditMenuItems node={node} choose={choose} />
					</>
				)}
			</HuntRowMenu>
		);
	return {
		openMenu,
		openRootRound(trigger: HTMLElement) {
			if (dialog.canSubmit && active.current?.kind !== 'draft') {
				setEditor({ kind: 'rootRound', anchor: { trigger } });
			}
		},
		openSolve(node: Puzzle, trigger: HTMLElement) {
			if (dialog.canSubmit && active.current?.kind !== 'draft') {
				setEditor({
					kind: 'dialog',
					action: 'solve',
					node,
					anchor: { trigger },
				});
			}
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
			<MenuButton
				icon="puzzle"
				label={
					node.type === 'round'
						? 'Add a puzzle'
						: 'Add a sibling puzzle'
				}
				onClick={open('addPuzzle')}
			>
				{node.type === 'round' ? 'Puzzle' : 'Sibling puzzle'}
			</MenuButton>
			{node.type === 'round' && (
				<MenuButton
					icon="round"
					label="Add a round"
					onClick={open('addRound')}
				>
					Round
				</MenuButton>
			)}
			<MenuSection>Change...</MenuSection>
			<MenuButton
				icon="rename"
				label="Change name"
				onClick={open('editName')}
			>
				Name
			</MenuButton>
			<MenuButton
				icon="parent"
				label="Change parent"
				onClick={open('changeParent')}
			>
				Parent
			</MenuButton>
			<MenuButton
				icon="link"
				label="Change URL"
				onClick={open('editUrl')}
			>
				URL
			</MenuButton>
			{node.type === 'puzzle' && (
				<MenuButton
					icon="sheets"
					label="Change sheet ID"
					onClick={open('editSheetId')}
				>
					Sheet ID
				</MenuButton>
			)}
			{(node.type === 'puzzle' || !node.children.length) && (
				<>
					<MenuSection>Actions</MenuSection>
					{node.type === 'puzzle' && (
						<MenuButton icon="solve" onClick={open('solve')}>
							Solve
						</MenuButton>
					)}
					<MenuButton icon="delete" onClick={open('delete')}>
						Delete this {node.type}
					</MenuButton>
				</>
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
