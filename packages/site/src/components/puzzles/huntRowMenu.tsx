import * as React from 'react';
import type { Puzzle, Round } from '@belle-puzzles/puzzlehunt-model';
import { Menu } from '../../fast';
import { httpsUrl } from './httpsUrl';
import { HuntIcon, type HuntIconName } from './huntIcon';

export interface RowMenuAnchor {
	trigger: HTMLElement;
	/** A context menu opens at the pointer; the actions menu follows its button. */
	point?: { x: number; y: number };
}

export function HuntRowMenu({
	anchor,
	label,
	firstSection,
	children,
	onLeave,
}: {
	anchor: RowMenuAnchor;
	label: string;
	firstSection?: string;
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
				) {
					onLeave();
				}
			}}
		>
			{/* FAST's initial keyboard index is its first child, so keep the leading caption outside the menu. */}
			{firstSection && (
				<div className="hunt-menu-section">{firstSection}</div>
			)}
			<Menu aria-label={label}>{children}</Menu>
		</div>
	);
}

/** Keep menu items direct children so FAST can move focus past the section labels. */
export function MenuSection({ children }: { children: string }) {
	return (
		<div
			className="hunt-menu-section"
			role="separator"
			aria-label={children}
		>
			{children}
		</div>
	);
}

export function MenuButton({
	children,
	icon,
	label,
	disabled = false,
	onClick,
}: {
	children: React.ReactNode;
	icon: HuntIconName;
	label?: string;
	disabled?: boolean;
	onClick?(): void;
}) {
	return (
		<button
			type="button"
			role="menuitem"
			tabIndex={-1}
			aria-label={label}
			aria-disabled={disabled || undefined}
			onClick={disabled ? undefined : onClick}
		>
			<HuntIcon name={icon} />
			{children}
		</button>
	);
}

function Destination({
	href,
	icon,
	children,
	close,
}: {
	href: string;
	icon: HuntIconName;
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
			<HuntIcon name={icon} />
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
				<Destination href={url} icon={node.type} close={close}>
					{node.type === 'round' ? 'Round page' : 'Puzzle page'}
				</Destination>
			) : (
				<MenuButton icon={node.type} disabled>
					No HTTPS {node.type} link
				</MenuButton>
			)}
			{node.type === 'puzzle' &&
				(node.sheetId ? (
					<Destination
						icon="sheets"
						href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(
							node.sheetId
						)}`}
						close={close}
					>
						Google sheet
					</Destination>
				) : (
					<MenuButton icon="sheets" disabled>
						Google sheet (pending)
					</MenuButton>
				))}
			{channel ? (
				<Destination
					icon="discord"
					href={`discord://discord.com/channels/${guildId}/${channel}`}
					close={close}
				>
					Discord channel
				</Destination>
			) : (
				<MenuButton icon="discord" disabled>
					Discord channel (pending)
				</MenuButton>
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
			{(node.type === 'puzzle' || manage) && (
				<MenuSection>Actions</MenuSection>
			)}
			{node.type === 'puzzle' && (
				<MenuButton icon="solve" disabled={!canEdit} onClick={solve}>
					Solve
				</MenuButton>
			)}
			{manage && (
				<MenuButton icon="manage" disabled={!canEdit} onClick={manage}>
					Manage {node.type}&hellip;
				</MenuButton>
			)}
		</>
	);
}
