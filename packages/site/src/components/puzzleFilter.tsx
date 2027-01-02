import * as React from 'react';
import {
	puzzleSearchShortcutLabel,
	usePuzzleSearchShortcut,
} from './usePuzzleSearchShortcut';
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
			<label htmlFor={id}>Search puzzles</label>
			<div className="puzzle-filter-field">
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
				{showShortcutHint && !value && (
					<kbd aria-hidden="true">{puzzleSearchShortcutLabel()}</kbd>
				)}
			</div>
		</div>
	);
}
