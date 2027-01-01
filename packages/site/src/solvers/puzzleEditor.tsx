import * as React from 'react';
import { EmptyGridGenerator } from './emptyGridGenerator';
import { GridHelp, GridToolbar } from './gridInput';
import { SharePuzzle } from './sharePuzzle';
import type { usePuzzleEditor } from './usePuzzleEditor';

export function PuzzleEditor({
	editor,
	invalid,
	diagnostic,
	onSolve,
	cancel,
	next,
	canCancel,
	canAdvance,
	busy,
}: {
	editor: ReturnType<typeof usePuzzleEditor>;
	invalid?: boolean;
	diagnostic?: string;
	onSolve: () => void;
	cancel: () => void;
	next: () => void;
	canCancel: boolean;
	canAdvance: boolean;
	busy: boolean;
}) {
	const {
		puzzleType,
		definition,
		instructions,
		parser,
		text,
		gridType,
		types,
		formatGrid,
		canFormat,
	} = editor;
	const { syntax } = definition;
	const { example } = parser;
	const start = (event: React.FormEvent) => {
		event.preventDefault();
		onSolve();
	};
	const handleFormatShortcut = (
		event: React.KeyboardEvent<HTMLTextAreaElement>
	) => {
		if (
			!canFormat ||
			event.defaultPrevented ||
			event.nativeEvent.isComposing ||
			!event.shiftKey ||
			!event.altKey ||
			event.ctrlKey ||
			event.metaKey ||
			(event.key.toLowerCase() !== 'f' && event.code !== 'KeyF')
		) {
			return;
		}
		event.preventDefault();
		if (!event.repeat) {
			formatGrid();
		}
	};
	return (
		<section
			id="solver-input-pane"
			className="solver-input"
			aria-labelledby="puzzle-title"
		>
			<h1 id="puzzle-title">{definition.name}</h1>
			<p id="input-help">
				{instructions}
				{gridType && gridType !== 'square' ? (
					<GridHelp type={gridType} />
				) : syntax === 'clue-lists' ||
				  syntax === 'plain-text' ? null : syntax ===
				  'double-resolution' ? (
					' Enter the puzzle in a doubled-resolution grid. Use "#" for empty faces, "-" for empty horizontal edges, "|" for empty vertical edges, and "·" or "." for empty vertices. Whitespace other than line endings is ignored.'
				) : (
					' Use a dot (".") for an empty position and "#" for dark-square givens where supported. Whitespace other than line endings is ignored. Enclose multi-digit clues in [], (), or {} (for example, [10]). Rows must have equal numbers of cells.'
				)}
			</p>
			<form onSubmit={start}>
				<div className="solver-input-controls">
					<label htmlFor="puzzle-input">Puzzle text</label>
					<SharePuzzle
						puzzleType={puzzleType}
						text={text}
						gridType={gridType}
					/>
					<button type="button" onClick={editor.loadExample}>
						Load example
					</button>
				</div>
				<div className="solver-grid-editor">
					<textarea
						id="puzzle-input"
						value={text}
						placeholder={`${example}\n\n(example)`}
						onChange={(event) => editor.edit(event.target.value)}
						onKeyDown={handleFormatShortcut}
						aria-invalid={invalid || undefined}
						aria-describedby={
							invalid ? 'input-help solver-error' : 'input-help'
						}
						spellCheck={false}
						rows={12}
						required
					/>
					<GridToolbar
						types={types}
						selected={gridType}
						onChange={editor.changeGridType}
						canFormat={canFormat}
						onFormat={parser.format && formatGrid}
						onUndo={editor.undoFormat}
					/>
				</div>
				<div className="solver-actions">
					<button
						type="button"
						disabled={!canCancel}
						onClick={cancel}
					>
						Cancel
					</button>
					<div className="solver-forward-actions">
						<button
							type="button"
							disabled={!canAdvance}
							onClick={next}
						>
							Find next solution
						</button>
						<button type="submit" disabled={busy || !text.trim()}>
							Solve
						</button>
					</div>
				</div>
				{syntax === 'double-resolution' && <EmptyGridGenerator />}
				{diagnostic && (
					<p role="status">
						<samp className="solver-parse-diagnostic">
							{diagnostic}
						</samp>
					</p>
				)}
			</form>
		</section>
	);
}
