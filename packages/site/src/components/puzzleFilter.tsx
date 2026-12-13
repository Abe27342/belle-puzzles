import * as React from 'react';
import { usePuzzleSearchShortcut } from './usePuzzleSearchShortcut';
import './puzzleFilter.css';

interface PuzzleFilterProps {
	value: string;
	onChange: (value: string) => void;
	shortcutEnabled?: boolean;
	showShortcutHint?: boolean;
	inputRef?: React.RefObject<HTMLInputElement>;
	inputProps?: Pick<
		React.InputHTMLAttributes<HTMLInputElement>,
		| 'onKeyDown'
		| 'onFocus'
		| 'onBlur'
		| 'aria-controls'
		| 'aria-activedescendant'
	>;
}

export function PuzzleFilter({
	value,
	onChange,
	shortcutEnabled = false,
	showShortcutHint = shortcutEnabled,
	inputRef,
	inputProps,
}: PuzzleFilterProps) {
	const id = React.useId();
	const localRef = React.useRef<HTMLInputElement>(null);
	const ref = inputRef ?? localRef;

	usePuzzleSearchShortcut(
		shortcutEnabled,
		React.useCallback(
			(event: KeyboardEvent) => {
				const input = ref.current;
				if (
					!input?.isConnected ||
					input.matches(':disabled') ||
					input.closest('[hidden], [inert]')
				) {
					return;
				}
				input.focus();
				if (input.ownerDocument.activeElement !== input) {
					return;
				}
				input.select();
				event.preventDefault();
			},
			[ref]
		)
	);

	return (
		<div className="puzzle-filter">
			<div className="puzzle-filter-heading">
				<label htmlFor={id}>Search puzzles</label>
				{showShortcutHint && <small>Ctrl+K / Cmd+K</small>}
			</div>
			<input
				{...inputProps}
				ref={ref}
				id={id}
				type="search"
				value={value}
				onChange={(event) => onChange(event.target.value)}
				placeholder="Puzzle name"
				aria-keyshortcuts={
					shortcutEnabled ? 'Control+K Meta+K' : undefined
				}
			/>
		</div>
	);
}
