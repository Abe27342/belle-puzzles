import * as React from 'react';
import type { TreeItem as FastTreeItem } from '@microsoft/fast-foundation';
import type {
	Puzzle,
	PuzzlehuntView,
	Round,
} from '@belle-puzzles/puzzlehunt-model';
import { Anchor, TreeItem, TreeView } from '../../fast';
import {
	projectHuntTree,
	type HuntTreeEntry,
	type HuntTreeView,
} from './huntTreeProjection';
import TimeAgo from './timeAgo';

type ContextMenuHandler = (
	event: React.MouseEvent<HTMLElement>,
	node: Puzzle | Round
) => void;

interface HuntTreeProps {
	hunt: PuzzlehuntView;
	showPending: boolean;
	guildId: string;
	query: string;
	view: HuntTreeView;
	onContextMenu?: ContextMenuHandler;
}

export function HuntTree({
	hunt,
	showPending,
	guildId,
	query,
	view,
	onContextMenu,
}: HuntTreeProps) {
	const expanded = React.useRef(new Set<string>()).current;
	const { entries, emptyMessage } = React.useMemo(
		() => projectHuntTree(hunt, query, view),
		[hunt, query, view]
	);
	const normalizedQuery = query.trim().toLowerCase();
	if (!entries.length) return <p role="status">{emptyMessage}</p>;
	return (
		<TreeView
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
					query={normalizedQuery}
					expanded={expanded}
					showPending={showPending}
					onContextMenu={onContextMenu}
				/>
			))}
		</TreeView>
	);
}

interface ItemProps {
	entry: HuntTreeEntry;
	guildId: string;
	query: string;
	expanded: Set<string>;
	showPending: boolean;
	onContextMenu?: ContextMenuHandler;
}

function HuntItem({ entry: { node, children }, ...props }: ItemProps) {
	const { query, expanded, onContextMenu } = props;
	const { id, type } = node;
	const row = React.useRef<HTMLDivElement>(null);
	React.useLayoutEffect(() => {
		if (type !== 'round') return;
		const el = row.current.parentElement as FastTreeItem;
		// FAST owns interactive expansion. Passing `expanded` as a React prop
		// would write it again on every wrapper update, undoing arrow-key edits.
		el.expanded = !!query || expanded.has(id);
		if (query) return;
		const remember = (event: Event) => {
			if (event.target !== el) return; // expanded-change bubbles
			if (el.expanded) expanded.add(id);
			else expanded.delete(id);
		};
		el.addEventListener('expanded-change', remember);
		return () => el.removeEventListener('expanded-change', remember);
	}, [expanded, query, id, type]);

	return (
		<TreeItem
			id={`${type}-obj-${id}`}
			onContextMenu={
				onContextMenu &&
				((event) => {
					// Resource links keep their browser menu.
					if ((event.target as Element).closest('a, fast-anchor'))
						return;
					event.stopPropagation();
					onContextMenu(event, node);
				})
			}
		>
			<div className="hunt-tree-row" ref={row}>
				<HuntRow
					node={node}
					guildId={props.guildId}
					showPending={props.showPending}
				/>
			</div>
			{children?.map((entry) => (
				<HuntItem key={entry.node.id} entry={entry} {...props} />
			))}
		</TreeItem>
	);
}

function HuntRow({
	node,
	guildId,
	showPending,
}: {
	node: Round | Puzzle;
	guildId: string;
	showPending: boolean;
}) {
	const channel =
		node.type === 'round'
			? node.discord?.indexChannelId
			: node.discord?.channelId;
	return (
		<>
			<span className="hunt-tree-name">{node.name}</span>
			<div className="hunt-tree-links">
				<Anchor href={node.url} target="_blank">
					{node.type === 'puzzle' ? 'Puzzle' : 'Round'} Link
				</Anchor>
				{channel ? (
					<Anchor
						href={`discord://discord.com/channels/${guildId}/${channel}`}
						target="_blank"
					>
						Discord
					</Anchor>
				) : (
					showPending && <span>Discord pending</span>
				)}
				{node.type === 'puzzle' && (
					<>
						<Anchor
							href={`/hunt/${encodeURIComponent(
								guildId
							)}/puzzle/${encodeURIComponent(node.id)}`}
						>
							Open sheet in Belle
						</Anchor>
						{node.sheetId ? (
							<Anchor
								href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(
									node.sheetId
								)}`}
								target="_blank"
							>
								Spreadsheet
							</Anchor>
						) : (
							showPending && <span>Spreadsheet pending</span>
						)}
					</>
				)}
			</div>
			{node.type === 'puzzle' &&
				(node.answer ? (
					<span>Answer: {node.answer}</span>
				) : (
					node.status &&
					node.lastStatusUpdate != null && (
						<span>
							Status: "{node.status}"{' '}
							<TimeAgo date={node.lastStatusUpdate} />
						</span>
					)
				))}
		</>
	);
}
