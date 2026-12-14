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
import type { AddRow } from './modals/addModal';
import { SolveModal } from './modals/solveModal';

type HuntNode = Round | Puzzle;
type DialogAction =
	| 'changeParent'
	| 'editName'
	| 'editUrl'
	| 'editSheetId'
	| 'delete'
	| 'solve';
type EditAction = 'addPuzzle' | 'addRound' | DialogAction;
type AddEditor = {
	kind: 'add';
	key: string;
	createType: CompanionDraft['createType'];
	parentId?: string;
	rows: AddRow[];
	anchor?: RowMenuAnchor;
	node?: HuntNode;
};
type Editor =
	| AddEditor
	| { kind: 'actions' | 'manage'; node: HuntNode; anchor: RowMenuAnchor }
	| {
			kind: 'dialog';
			node: HuntNode;
			anchor: RowMenuAnchor;
			action: DialogAction;
	  };

function newAddEditor(
	createType: AddEditor['createType'],
	{ name, url } = { name: '', url: '' }
): AddEditor {
	const key = crypto.randomUUID();
	return {
		kind: 'add',
		key,
		createType,
		rows: [{ key, name, url }],
	};
}

/** Owns editing for both views. A tree row supplies its model node, not a DOM id. */
export function useHuntEditing(
	puzzlehunt: IPuzzlehunt,
	snapshot: PuzzlehuntView
) {
	const { postgresModel: model, getAuthenticatedOwner } = useHuntSession();
	const [editor, setEditor] = React.useState<Editor>();
	const openDraft = React.useCallback((draft: CompanionDraft) => {
		const next = newAddEditor(draft.createType, draft);
		setEditor((current) => {
			if (
				current?.kind !== 'add' ||
				current.createType !== draft.createType
			) {
				return next;
			}
			const [first] = current.rows;
			const [row] = next.rows;
			// Fill the initial blank manual row in place so its input keeps focus.
			const fillBlank =
				current.anchor &&
				current.rows.length === 1 &&
				first.key === current.key &&
				!first.name &&
				!first.url;
			return {
				...current,
				rows: fillBlank
					? [{ ...row, key: first.key }]
					: [...current.rows, row],
			};
		});
	}, []);
	useCompanionBridge(model, getAuthenticatedOwner, openDraft);
	const target = editor?.node;
	const node =
		target &&
		(target.type === 'round' ? snapshot.rounds : snapshot.puzzles).find(
			(candidate) => candidate.id === target.id
		);
	const isMenu = editor?.kind === 'actions' || editor?.kind === 'manage';
	const trigger = editor?.anchor?.trigger;
	const focusAfterClose = React.useRef<HTMLElement>();
	const dismiss = React.useCallback(() => {
		setEditor((current) => (current === editor ? undefined : current));
	}, [editor]);
	const close = React.useCallback(() => {
		focusAfterClose.current = trigger;
		dismiss();
	}, [trigger, dismiss]);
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
		if ((target && !node) || !trigger.isConnected) {
			dismiss();
			return;
		}
		// FAST dialogs handle Escape and clicks on their own backdrop.
		if (!isMenu) {
			return;
		}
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
	}, [trigger, target, node, isMenu, close, dismiss]);

	function openMenu(node: HuntNode, anchor: RowMenuAnchor) {
		setEditor((current) =>
			current?.anchor?.trigger === anchor.trigger && !anchor.point
				? undefined
				: { kind: anchor.point ? 'manage' : 'actions', node, anchor }
		);
	}
	const dialog: EditDialogActions = {
		canSubmit: !model?.isPending,
		close,
		submitEdit(edit) {
			if (
				model?.isPending ||
				(editor?.kind === 'add' && !getAuthenticatedOwner?.())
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
		if (isMenu && node && dialog.canSubmit) {
			if (action === 'addPuzzle' || action === 'addRound') {
				setEditor({
					...newAddEditor(action === 'addRound' ? 'round' : 'puzzle'),
					anchor: editor.anchor,
					node,
					parentId: node.type === 'round' ? node.id : node.parentId,
				});
			} else {
				setEditor({
					kind: 'dialog',
					anchor: editor.anchor,
					node,
					action,
				});
			}
		}
	}
	const overlay =
		editor?.kind === 'add' ? (
			<AddModal
				key={editor.key}
				puzzlehunt={puzzlehunt}
				rounds={snapshot.rounds}
				destination={{
					createType: editor.createType,
					parentId: editor.parentId,
				}}
				rows={editor.rows}
				updateRows={(update) =>
					setEditor((current) =>
						current?.kind === 'add' && current.key === editor.key
							? { ...current, rows: update(current.rows) }
							: current
					)
				}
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
				onLeave={dismiss}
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
			if (dialog.canSubmit) {
				setEditor({ ...newAddEditor('round'), anchor: { trigger } });
			}
		},
		openSolve(node: Puzzle, trigger: HTMLElement) {
			if (dialog.canSubmit) {
				setEditor({
					kind: 'dialog',
					action: 'solve',
					node,
					anchor: { trigger },
				});
			}
		},
		menuNodeId: isMenu ? node?.id : undefined,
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
	action: DialogAction;
	rounds: readonly Round[];
	puzzleObj: HuntNode;
	puzzlehunt: IPuzzlehunt;
}) {
	switch (action) {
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
