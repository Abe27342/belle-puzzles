import * as React from 'react';
import type {
	IPuzzlehunt,
	PuzzlehuntView,
} from '@belle-puzzles/puzzlehunt-model';
import { PuzzleFilter } from '../puzzleFilter';
import { usePuzzleSearchShortcut } from '../usePuzzleSearchShortcut';
import { HuntTree } from './huntTree';
import { useHuntTreeSearch } from './useHuntTreeSearch';

export function PuzzleSwitcher({
	hunt,
	puzzleId,
}: {
	hunt: IPuzzlehunt;
	puzzleId: string;
}) {
	const dialog = React.useRef<HTMLDialogElement>(null);
	const trigger = React.useRef<HTMLButtonElement>(null);
	const [open, setOpen] = React.useState(false);
	const titleId = React.useId();
	React.useEffect(() => {
		if (dialog.current.open) dialog.current.close();
	}, [puzzleId]);
	function show() {
		dialog.current.showModal();
		setOpen(true);
	}
	const onShortcut = React.useCallback((event: KeyboardEvent) => {
		event.preventDefault();
		show();
	}, []);
	usePuzzleSearchShortcut(!open, onShortcut);
	return (
		<>
			<button
				type="button"
				ref={trigger}
				onClick={show}
				aria-haspopup="dialog"
				aria-keyshortcuts="Control+K Meta+K"
				title="Switch puzzle (Ctrl+K / Cmd+K)"
			>
				Switch puzzle
			</button>
			<dialog
				ref={dialog}
				aria-labelledby={titleId}
				className="puzzle-switcher"
				onClose={() => {
					setOpen(false);
					trigger.current?.focus();
				}}
				onClick={(event) => {
					if (event.target === event.currentTarget)
						dialog.current.close();
				}}
			>
				{open && (
					<div className="puzzle-switcher-body">
						<div className="puzzle-switcher-heading">
							<h2 id={titleId}>Switch puzzle</h2>
							<button
								type="button"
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
	const { filter, ...tree } = useHuntTreeSearch(hunt, 'tree', puzzleId);
	const input = React.useRef<HTMLInputElement>(null);
	React.useLayoutEffect(() => input.current.focus(), []);
	return (
		<>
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
