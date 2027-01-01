import * as React from 'react';
import { puzzleInput, puzzleTypes, type GridType } from '@belle-puzzles/solver';
import { errorMessage } from './errors';
import { decodePuzzleFragment, type PuzzleDraft } from './puzzleFragment';
import type { SolverDiagnostic } from './solverSession';

export type EditorOptions = {
	puzzleType: string;
	initialText?: string;
	initialGridType?: GridType;
	onGridChange?: (type?: GridType) => void;
	onTextChange?: (text: string) => void;
	hash?: string;
};

export function usePuzzleEditor(
	{
		puzzleType,
		initialText = '',
		initialGridType,
		onGridChange,
		onTextChange,
		hash = '',
	}: EditorOptions,
	resetSession: () => void
) {
	const definition = puzzleTypes[puzzleType];
	const { inputs } = definition;
	const types = React.useMemo(
		() => inputs.flatMap((input) => input.geometry ?? []),
		[inputs]
	);
	const [draft, setDraft] = React.useState<
		PuzzleDraft & { beforeFormat?: string }
	>(() => ({
		text: initialText,
		gridType:
			initialGridType && types.includes(initialGridType)
				? initialGridType
				: inputs[0].geometry,
	}));
	const { text, gridType, beforeFormat } = draft;
	const { parser, instructions } = puzzleInput(definition, gridType);
	const [error, setError] = React.useState<SolverDiagnostic>();
	const replace = React.useCallback(
		(next: PuzzleDraft, undo?: string) => {
			resetSession();
			setError(undefined);
			setDraft({ ...next, beforeFormat: undo });
			onTextChange?.(next.text);
		},
		[resetSession, onTextChange]
	);
	const loadPuzzle = React.useCallback(
		(next: PuzzleDraft) => {
			onGridChange?.(next.gridType);
			replace(next);
		},
		[onGridChange, replace]
	);

	React.useEffect(() => {
		let shared: PuzzleDraft | undefined;
		try {
			shared = decodePuzzleFragment(hash, inputs);
		} catch (error) {
			if (!(error instanceof URIError)) {
				throw error;
			}
			setError({
				message:
					'Invalid puzzle URL: the shared grid could not be decoded. Paste the puzzle text or ask for a new link.',
			});
			return;
		}
		if (shared) {
			loadPuzzle(shared);
		}
	}, [hash, inputs, loadPuzzle]);

	function formatGrid() {
		if (!parser.format) {
			return;
		}
		let formatted: string;
		try {
			formatted = parser.format(text);
		} catch (error) {
			setError({
				message: errorMessage(error) || 'Cannot format this grid.',
				invalidInput: true,
			});
			return;
		}
		if (formatted !== text) {
			replace({ text: formatted, gridType }, text);
		}
	}
	const edit = (value: string) => replace({ text: value, gridType });
	return {
		puzzleType,
		definition,
		parser,
		instructions,
		types,
		gridType,
		text,
		error,
		clearError: () => setError(undefined),
		edit,
		changeGridType: (gridType: GridType) => loadPuzzle({ text, gridType }),
		loadExample: () => edit(parser.example),
		canFormat: !!parser.format && !!text.trim(),
		formatGrid,
		undoFormat:
			beforeFormat === undefined ? undefined : () => edit(beforeFormat),
	};
}
