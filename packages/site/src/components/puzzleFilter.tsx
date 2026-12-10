import * as React from 'react';
import './puzzleFilter.css';

interface PuzzleFilterProps {
	value: string;
	onChange: (value: string) => void;
	shortcutEnabled?: boolean;
	inputRef?: React.RefObject<HTMLInputElement>;
}

export function PuzzleFilter({
	value,
	onChange,
	shortcutEnabled = false,
	inputRef,
}: PuzzleFilterProps) {
	const id = React.useId();
	const localRef = React.useRef<HTMLInputElement>(null);
	const ref = inputRef ?? localRef;

	React.useEffect(() => {
		if (!shortcutEnabled) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (
				event.defaultPrevented ||
				event.isComposing ||
				event.keyCode === 229 ||
				event.altKey ||
				event.shiftKey ||
				event.ctrlKey === event.metaKey ||
				event.key.toLowerCase() !== 'k'
			) {
				return;
			}

			const input = ref.current;
			if (
				!input?.isConnected ||
				input.matches(':disabled') ||
				input.closest('[hidden], [inert]')
			) {
				return;
			}
			input.focus();
			if (input.ownerDocument.activeElement !== input) return;
			input.select();
			event.preventDefault();
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	}, [ref, shortcutEnabled]);

	return (
		<div className="puzzle-filter">
			<div className="puzzle-filter-heading">
				<label htmlFor={id}>Search puzzles</label>
				{shortcutEnabled && <small>Ctrl+K / Cmd+K</small>}
			</div>
			<input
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
