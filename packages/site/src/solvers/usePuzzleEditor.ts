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

export type PuzzleEditorModel = ReturnType<typeof usePuzzleEditor>;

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
	const types = inputs.flatMap((input) => input.geometry ?? []);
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
	const input = puzzleInput(definition, gridType);
	const [error, setError] = React.useState<SolverDiagnostic>();
	const replace = React.useCallback(
		(next: PuzzleDraft & { beforeFormat?: string }) => {
			resetSession();
			setError(undefined);
			setDraft(next);
			onTextChange?.(next.text);
		},
		[resetSession, onTextChange]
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
			onGridChange?.(shared.gridType);
			replace(shared);
		}
	}, [hash, inputs, onGridChange, replace]);

	function formatGrid() {
		if (!input.parser.format) {
			return;
		}
		let formatted: string;
		try {
			formatted = input.parser.format(text);
		} catch (error) {
			setError({
				message: errorMessage(error) || 'Cannot format this grid.',
				invalidInput: true,
			});
			return;
		}
		if (formatted !== text) {
			replace({ text: formatted, gridType, beforeFormat: text });
		}
	}
	return {
		...input,
		puzzleType,
		definition,
		types,
		gridType,
		text,
		error,
		clearError: () => setError(undefined),
		edit: (text: string) => replace({ text, gridType }),
		changeGridType(gridType: GridType) {
			onGridChange?.(gridType);
			replace({ text, gridType });
		},
		formatGrid: input.parser.format && formatGrid,
		undoFormat:
			beforeFormat === undefined
				? undefined
				: () => replace({ text: beforeFormat, gridType }),
	};
}
