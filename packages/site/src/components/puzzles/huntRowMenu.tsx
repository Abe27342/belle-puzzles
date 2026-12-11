import * as React from 'react';
import type { Puzzle, Round } from '@belle-puzzles/puzzlehunt-model';
import { Menu } from '../../fast';
import { httpsUrl } from './httpsUrl';

export interface RowMenuAnchor {
	trigger: HTMLElement;
	/** A context menu opens at the pointer; the actions menu follows its button. */
	point?: { x: number; y: number };
}

export function HuntRowMenu({
	anchor,
	label,
	children,
	onLeave,
}: {
	anchor: RowMenuAnchor;
	label: string;
	children: React.ReactNode;
	onLeave(): void;
}) {
	const popup = React.useRef<HTMLDivElement>(null);
	React.useLayoutEffect(() => {
		const el = popup.current;
		function place() {
			const { right, top, bottom } =
				anchor.trigger.getBoundingClientRect();
			const x = anchor.point?.x ?? right - el.offsetWidth;
			const y = anchor.point?.y ?? bottom;
			const above = (anchor.point?.y ?? top) - el.offsetHeight;
			el.style.left = `${Math.max(
				0,
				Math.min(
					x,
					document.documentElement.clientWidth - el.offsetWidth
				)
			)}px`;
			el.style.top = `${Math.max(
				0,
				y + el.offsetHeight <= window.innerHeight ? y : above
			)}px`;
		}
		place();
		window.addEventListener('resize', place);
		window.addEventListener('scroll', place, true);
		return () => {
			window.removeEventListener('resize', place);
			window.removeEventListener('scroll', place, true);
		};
	}, [anchor, children]);
	React.useLayoutEffect(() => {
		popup.current.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
	}, [anchor, label]);
	return (
		<div
			ref={popup}
			className="hunt-row-menu"
			onClick={(e) => e.stopPropagation()}
			onBlur={(event) => {
				if (
					event.relatedTarget instanceof Node &&
					!event.currentTarget.contains(event.relatedTarget) &&
					event.relatedTarget !== anchor.trigger
				)
					onLeave();
			}}
		>
			<Menu aria-label={label}>{children}</Menu>
		</div>
	);
}

/** Native links and buttons handle activation; FAST handles arrow-key navigation. */
export function MenuButton({
	children,
	disabled = false,
	onClick,
}: {
	children: React.ReactNode;
	disabled?: boolean;
	onClick?(): void;
}) {
	return (
		<button
			type="button"
			role="menuitem"
			tabIndex={-1}
			aria-disabled={disabled || undefined}
			onClick={disabled ? undefined : onClick}
		>
			{children}
		</button>
	);
}

function Destination({
	href,
	children,
	close,
}: {
	href: string;
	children: string;
	close(): void;
}) {
	return (
		<a
			href={href}
			role="menuitem"
			target="_blank"
			rel="noreferrer"
			onClick={close}
		>
			{children}
		</a>
	);
}

function RowDestinations({
	node,
	guildId,
	close,
}: {
	node: Round | Puzzle;
	guildId: string;
	close(): void;
}) {
	const url = httpsUrl(node.url);
	const channel =
		node.type === 'round'
			? node.discord?.indexChannelId
			: node.discord?.channelId;
	return (
		<>
			{url ? (
				<Destination
					href={url}
					close={close}
				>{`Open original ${node.type}`}</Destination>
			) : (
				<MenuButton disabled>No HTTPS {node.type} link</MenuButton>
			)}
			{node.type === 'puzzle' &&
				(node.sheetId ? (
					<Destination
						href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(
							node.sheetId
						)}`}
						close={close}
					>
						Open in Google Sheets
					</Destination>
				) : (
					<MenuButton disabled>Spreadsheet pending</MenuButton>
				))}
			{channel ? (
				<Destination
					href={`discord://discord.com/channels/${guildId}/${channel}`}
					close={close}
				>
					Open Discord channel
				</Destination>
			) : (
				<MenuButton disabled>Discord pending</MenuButton>
			)}
		</>
	);
}

export function RowActions({
	node,
	guildId,
	canEdit,
	solve,
	manage,
	close,
}: {
	node: Round | Puzzle;
	guildId: string;
	canEdit: boolean;
	solve(): void;
	manage?(): void;
	close(): void;
}) {
	return (
		<>
			<RowDestinations node={node} guildId={guildId} close={close} />
			{node.type === 'puzzle' && (
				<>
					<hr />
					<MenuButton disabled={!canEdit} onClick={solve}>
						Solve
					</MenuButton>
				</>
			)}
			{manage && (
				<>
					<hr />
					<MenuButton disabled={!canEdit} onClick={manage}>
						Manage {node.type}&hellip;
					</MenuButton>
				</>
			)}
		</>
	);
}
