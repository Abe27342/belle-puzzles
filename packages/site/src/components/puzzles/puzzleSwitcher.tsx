import * as React from 'react';
import type {
	IPuzzlehunt,
	PuzzlehuntView,
} from '@belle-puzzles/puzzlehunt-model';
import { PuzzleFilter } from '../puzzleFilter';
import { useBackdropDismissHandlers } from '../useBackdropDismissHandlers';
import { usePuzzleSearchShortcut } from '../usePuzzleSearchShortcut';
import { HuntTree } from './huntTree';
import { ShowSolvedPuzzles, useShowSolvedPuzzles } from './showSolvedPuzzles';
import { useHuntTreeSearch } from './useHuntTreeSearch';
import { HuntIcon } from './huntIcon';

export function PuzzleSwitcher({
	hunt,
	puzzleId,
	beforeOpen,
	shortcutEnabled,
}: {
	hunt: IPuzzlehunt;
	puzzleId: string;
	beforeOpen(): void;
	shortcutEnabled: boolean;
}) {
	const dialog = React.useRef<HTMLDialogElement>(null);
	const backdropDismissHandlers = useBackdropDismissHandlers(() =>
		dialog.current.close()
	);
	const trigger = React.useRef<HTMLButtonElement>(null);
	const [open, setOpen] = React.useState(false);
	const titleId = React.useId();
	React.useEffect(() => {
		if (dialog.current.open) {
			dialog.current.close();
		}
	}, [puzzleId]);
	const show = React.useCallback(() => {
		beforeOpen();
		dialog.current.showModal();
		setOpen(true);
	}, [beforeOpen]);
	const onShortcut = React.useCallback(
		(event: KeyboardEvent) => {
			event.preventDefault();
			show();
		},
		[show]
	);
	usePuzzleSearchShortcut(shortcutEnabled && !open, onShortcut);
	return (
		<>
			<button
				type="button"
				ref={trigger}
				onClick={show}
				aria-haspopup="dialog"
				aria-keyshortcuts="Control+K Meta+K"
				aria-label="Switch puzzle"
				className="workspace-action"
			>
				<HuntIcon name="switch" />
				<kbd aria-hidden="true" className="workspace-shortcut">
					{/Mac|iPhone|iPad|iPod/i.test(navigator.platform)
						? '\u2318K'
						: 'Ctrl+K'}
				</kbd>
			</button>
			<dialog
				ref={dialog}
				aria-labelledby={titleId}
				className="puzzle-switcher"
				onClose={() => {
					setOpen(false);
					trigger.current?.focus();
				}}
				{...backdropDismissHandlers}
			>
				{open && (
					<div className="puzzle-switcher-body">
						<div className="puzzle-switcher-heading">
							<h2 id={titleId}>Switch puzzle</h2>
							<button
								type="button"
								className="workspace-action"
								onClick={() => dialog.current.close()}
							>
								Close
							</button>
						</div>
						<SwitcherTree
							hunt={hunt.view}
							guildId={hunt.guildId}
							puzzleId={puzzleId}
							close={() => dialog.current.close()}
						/>
					</div>
				)}
			</dialog>
		</>
	);
}

function SwitcherTree({
	hunt,
	guildId,
	puzzleId,
	close,
}: {
	hunt: PuzzlehuntView;
	guildId: string;
	puzzleId: string;
	close(): void;
}) {
	const showSolved = useShowSolvedPuzzles();
	const { filter, ...tree } = useHuntTreeSearch(
		hunt,
		'tree',
		puzzleId,
		showSolved
	);
	const input = React.useRef<HTMLInputElement>(null);
	React.useLayoutEffect(() => input.current.focus(), []);
	return (
		<>
			<ShowSolvedPuzzles checked={showSolved} />
			<PuzzleFilter inputRef={input} {...filter} shortcutEnabled />
			<HuntTree
				{...tree}
				guildId={guildId}
				view="tree"
				onNavigate={close}
			/>
		</>
	);
}
