import * as React from 'react';
import type { TreeItem as FastTreeItem } from '@microsoft/fast-foundation';
import type { Puzzle, Round } from '@belle-puzzles/puzzlehunt-model';
import { NavLink } from 'react-router-dom';
import { TreeItem, TreeView } from '../../fast';
import type { RowMenuAnchor } from './huntRowMenu';
import type { HuntTreeEntry, HuntTreeView } from './huntTreeProjection';
import TimeAgo from './timeAgo';

interface RowMenus {
	openMenu(node: Puzzle | Round, anchor: RowMenuAnchor): void;
	openSolve(node: Puzzle, trigger: HTMLElement): void;
	canEdit: boolean;
	menuNodeId?: string;
}

interface RowInteraction {
	menus?: RowMenus;
	onNavigate?(): void;
	activeId?: string;
	activeLink: React.RefObject<HTMLAnchorElement>;
	isExpanded(id: string): boolean;
	onExpand(id: string, open: boolean): void;
}

interface HuntTreeProps extends RowInteraction {
	treeId: string;
	entries: HuntTreeEntry[];
	emptyMessage?: string;
	guildId: string;
	view: HuntTreeView;
}

export function HuntTree({
	treeId,
	entries,
	emptyMessage,
	guildId,
	view,
	...interaction
}: HuntTreeProps) {
	if (!entries.length) {
		return <p role="status">{emptyMessage}</p>;
	}
	return (
		<TreeView
			id={treeId}
			className="hunt-tree"
			aria-label={
				view === 'tree' ? 'Rounds and puzzles' : 'Recent status changes'
			}
		>
			{entries.map((entry) => (
				<HuntItem
					key={entry.node.id}
					entry={entry}
					guildId={guildId}
					{...interaction}
				/>
			))}
		</TreeView>
	);
}

interface ItemProps extends RowInteraction {
	entry: HuntTreeEntry;
	guildId: string;
}

function HuntItem({ entry: { node, children }, ...props }: ItemProps) {
	const { onExpand, menus, onNavigate } = props;
	const { id, type } = node;
	const expanded = type === 'round' && props.isExpanded(id);
	const active = props.activeId === id;
	const row = React.useRef<HTMLDivElement>(null);
	const actions = React.useRef<HTMLButtonElement>(null);
	React.useLayoutEffect(() => {
		if (type !== 'round') {
			return;
		}
		const el = row.current.parentElement as FastTreeItem;
		// FAST owns interactive expansion. Passing `expanded` as a React prop
		// would write it again on every wrapper update, undoing arrow-key edits.
		el.expanded = expanded;
		const remember = (event: Event) => {
			if (event.target === el) {
				onExpand(id, el.expanded);
			}
		};
		el.addEventListener('expanded-change', remember);
		return () => el.removeEventListener('expanded-change', remember);
	}, [expanded, onExpand, id, type]);

	return (
		<TreeItem
			id={`${type}-obj-${id}`}
			onContextMenu={(event) => {
				if (!menus) {
					return;
				}
				event.preventDefault();
				event.stopPropagation();
				const trigger = event.currentTarget;
				const rect = trigger.getBoundingClientRect();
				const point =
					event.clientX || event.clientY
						? { x: event.clientX, y: event.clientY }
						: { x: rect.left, y: rect.top };
				menus.openMenu(node, { trigger, point });
			}}
			onKeyDownCapture={(event) => {
				if (
					event.key === 'Enter' &&
					event.target === event.currentTarget
				) {
					// Make 'Enter' on a focused tree item behave as if the user clicked it.
					event.preventDefault();
					row.current
						.querySelector<HTMLElement>('.hunt-tree-name')
						?.click();
				}
			}}
		>
			<div
				className="hunt-tree-row"
				data-search-active={active || undefined}
				ref={row}
				onKeyDownCapture={(e) => {
					// FAST handles Enter on tree items; links and buttons need native activation.
					if (e.key === 'Enter') {
						e.stopPropagation();
					}
				}}
			>
				{node.type === 'puzzle' ? (
					<NavLink
						ref={active ? props.activeLink : undefined}
						className="hunt-tree-name"
						onClick={(event) => {
							if (
								event.button === 0 &&
								!event.ctrlKey &&
								!event.metaKey &&
								!event.shiftKey &&
								!event.altKey
							) {
								onNavigate?.();
							}
						}}
						to={`/hunt/${encodeURIComponent(
							props.guildId
						)}/puzzle/${encodeURIComponent(id)}`}
					>
						{node.name}
					</NavLink>
				) : children?.length ? (
					<button
						className="hunt-tree-name"
						type="button"
						aria-expanded={expanded}
						tabIndex={-1}
						onClick={() => {
							const item = row.current
								.parentElement as FastTreeItem;
							item.expanded = !item.expanded;
						}}
					>
						{node.name}
					</button>
				) : (
					<span className="hunt-tree-name">{node.name}</span>
				)}
				{node.type === 'puzzle' && (
					<PuzzleStatus
						node={node}
						onSolve={
							menus?.canEdit
								? () => menus.openSolve(node, actions.current)
								: undefined
						}
					/>
				)}
				{menus && (
					<button
						ref={actions}
						type="button"
						className="hunt-row-more"
						aria-label={`Actions for ${node.name}`}
						aria-haspopup="menu"
						aria-expanded={menus.menuNodeId === node.id}
						onClick={(event) => {
							event.stopPropagation();
							menus.openMenu(node, {
								trigger: event.currentTarget,
							});
						}}
					>
						&hellip;
					</button>
				)}
			</div>
			{children?.map((entry) => (
				<HuntItem key={entry.node.id} entry={entry} {...props} />
			))}
		</TreeItem>
	);
}

function PuzzleStatus({ node, onSolve }: { node: Puzzle; onSolve?(): void }) {
	const status = node.answer ? (
		<>Answer: {node.answer}</>
	) : node.status && node.lastStatusUpdate != null ? (
		<>
			Status: "{node.status}" <TimeAgo date={node.lastStatusUpdate} />
		</>
	) : null;
	if (!onSolve) {
		return status && <span>{status}</span>;
	}
	return (
		<span
			className="hunt-tree-solution"
			title="Solve puzzle"
			onClick={(event) => {
				event.stopPropagation();
				onSolve();
			}}
		>
			{status}
		</span>
	);
}
