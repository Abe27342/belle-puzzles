import * as React from 'react';

export function PuzzleFilter({
	inputRef,
	value,
	onChange,
}: {
	inputRef: React.RefObject<HTMLInputElement>;
	value: string;
	onChange: (value: string) => void;
}) {
	return (
		<div className="solver-menu-search">
			<label htmlFor="puzzle-search">Search puzzles</label>
			<input
				ref={inputRef}
				id="puzzle-search"
				type="search"
				value={value}
				onChange={(event) => onChange(event.target.value)}
				placeholder="Puzzle name"
			/>
		</div>
	);
}
