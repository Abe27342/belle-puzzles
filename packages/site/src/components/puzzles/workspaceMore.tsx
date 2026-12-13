import * as React from 'react';
import type { Puzzle } from '@belle-puzzles/puzzlehunt-model';
import { HuntRowMenu, RowActions, type RowMenuAnchor } from './huntRowMenu';
import { HuntIcon } from './huntIcon';

export function WorkspaceMore({
	puzzle,
	guildId,
	canEdit,
	onSolve,
}: {
	puzzle: Puzzle;
	guildId: string;
	canEdit: boolean;
	onSolve(trigger: HTMLElement): void;
}) {
	const [anchor, setAnchor] = React.useState<RowMenuAnchor>();
	const container = React.useRef<HTMLDivElement>(null);
	React.useEffect(() => {
		if (!anchor) {
			return;
		}
		const outside = (event: PointerEvent) => {
			if (
				event.target instanceof Node &&
				!container.current?.contains(event.target)
			) {
				setAnchor(undefined);
			}
		};
		// A click into the sheet collapses the disclosure without a host pointer event.
		const toolbar = anchor.trigger.closest('details');
		const onToggle = () => {
			if (!toolbar.open) {
				setAnchor(undefined);
			}
		};
		document.addEventListener('pointerdown', outside);
		toolbar?.addEventListener('toggle', onToggle);
		return () => {
			document.removeEventListener('pointerdown', outside);
			toolbar?.removeEventListener('toggle', onToggle);
		};
	}, [anchor]);
	const close = () => {
		setAnchor(undefined);
		anchor?.trigger.focus();
	};
	return (
		<div
			ref={container}
			onKeyDownCapture={(event) => {
				if (anchor && event.key === 'Escape') {
					event.preventDefault();
					event.stopPropagation();
					close();
				}
			}}
		>
			<button
				type="button"
				className="workspace-action"
				aria-label="Puzzle actions"
				aria-haspopup="menu"
				aria-expanded={!!anchor}
				onClick={(event) =>
					setAnchor(
						anchor ? undefined : { trigger: event.currentTarget }
					)
				}
			>
				<HuntIcon name="more" />
			</button>
			{anchor && (
				<HuntRowMenu
					anchor={anchor}
					label="Puzzle actions"
					firstSection="Open..."
					onLeave={() => setAnchor(undefined)}
				>
					<RowActions
						node={puzzle}
						guildId={guildId}
						canEdit={canEdit}
						solve={() => {
							setAnchor(undefined);
							onSolve(anchor.trigger);
						}}
						close={close}
					/>
				</HuntRowMenu>
			)}
		</div>
	);
}
