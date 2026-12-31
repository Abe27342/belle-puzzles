import * as React from 'react';
import type { GridType, GridVariant } from '@belle-puzzles/solver';
import { Diagram } from './solutionView';
import { errorMessage } from './errors';

const labels = {
	square: 'Square',
	hexagonal: 'Hexagonal',
	triangular: 'Triangular',
};

export function GridTypeSelector({
	types,
	selected,
	onChange,
}: {
	types: GridType[];
	selected: GridType;
	onChange: (type: GridType) => void;
}) {
	if (types.length < 2) {
		return null;
	}
	return (
		<div className="solver-solution-controls">
			<fieldset>
				<legend>Grid type</legend>
				{types.map((type) => (
					<label key={type}>
						<input
							type="radio"
							name="grid-type"
							checked={type === selected}
							onChange={() => onChange(type)}
						/>{' '}
						{labels[type]}
					</label>
				))}
			</fieldset>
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
