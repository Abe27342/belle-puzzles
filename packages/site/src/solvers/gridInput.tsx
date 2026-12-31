import * as React from 'react';
import type { GridType, GridVariant } from '@belle-puzzles/solver';
import { Diagram } from './solutionView';
import { errorMessage } from './errors';

const labels = {
	square: 'Square',
	hexagonal: 'Hexagonal',
	triangular: 'Triangular',
};

export function GridToolbar({
	types,
	selected,
	onChange,
	onFormat,
	onUndo,
	canFormat,
}: {
	types: GridType[];
	selected: GridType;
	onChange: (type: GridType) => void;
	onFormat?: () => void;
	onUndo?: () => void;
	canFormat: boolean;
}) {
	if (types.length < 2 && !onFormat) {
		return null;
	}
	const action = onUndo ? 'Undo format' : 'Format grid';
	return (
		<div className="solver-grid-toolbar">
			{types.length > 1 && (
				<select
					aria-label="Grid type"
					value={selected}
					onChange={(event) =>
						onChange(types[event.currentTarget.selectedIndex])
					}
				>
					{types.map((type) => (
						<option key={type} value={type}>
							{labels[type]}
						</option>
					))}
				</select>
			)}
			{onFormat && (
				<button
					type="button"
					disabled={!canFormat}
					aria-label={action}
					aria-keyshortcuts={onUndo ? undefined : 'Shift+Alt+F'}
					title={onUndo ? action : 'Format grid (Shift+Alt+F)'}
					onClick={onUndo ?? onFormat}
				>
					<svg
						aria-hidden="true"
						width="20"
						height="20"
						viewBox="0 0 20 20"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.6"
						strokeLinecap="round"
						strokeLinejoin="round"
					>
						<path
							d={
								onUndo
									? 'M7 3 2 8l5 5M2 8h10a5 5 0 0 1 0 10H8'
									: 'M2 4h16M5 8h10M2 12h16M5 16h10'
							}
						/>
					</svg>
					<span>
						{onUndo ? 'Undo' : 'Format'}
						<span>{onUndo ? ' format' : ' grid'}</span>
					</span>
					{!onUndo && <kbd>Shift+Alt+F</kbd>}
				</button>
			)}
		</div>
	);
}

export function GridHelp({ type }: { type: Exclude<GridType, 'square'> }) {
	return (
		<>
			{type === 'hexagonal'
				? ' Start the first row with |. Start each later row with < or > to shift its first slot half a cell left or right from the row above.'
				: ' Start with an alternating header such as -*- or *-*. Use * for an upward tip and - for a top edge. Each row must match the header width.'}
			{
				' Use . for an empty cell and ~ for a missing cell. Spaces are ignored. Enclose multi-digit clues in [], () or {}.'
			}
		</>
	);
}

export function GridPreview({
	parser,
	text,
}: {
	parser: GridVariant['parser'];
	text: string;
}) {
	const [draft, setDraft] = React.useState<string>();
	React.useEffect(() => {
		const timer = window.setTimeout(() => setDraft(text), 200);
		return () => window.clearTimeout(timer);
	}, [text]);
	const preview = React.useMemo(() => {
		if (!draft?.trim() || !parser.preview) {
			return;
		}
		try {
			return { scene: parser.preview(draft) };
		} catch (error) {
			return {
				error: errorMessage(error) || 'Could not preview this input.',
			};
		}
	}, [parser, draft]);
	if (draft !== text || !preview) {
		return null;
	}
	return preview.scene ? (
		<>
			<div className="solver-solution-controls">
				<h3>Puzzle preview</h3>
			</div>
			<Diagram scene={preview.scene} label="Puzzle preview" preview />
		</>
	) : (
		<p className="site-feedback-error" role="status">
			<samp className="solver-parse-diagnostic">{preview.error}</samp>
		</p>
	);
}
