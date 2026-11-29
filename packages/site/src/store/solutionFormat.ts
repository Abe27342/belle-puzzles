import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

/**
 * Whether the user prefers to view solutions as text or as diagrams.
 */
export type SolutionFormat = 'text' | 'diagram';

const slice = createSlice({
	name: 'solutionFormat',
	initialState: (): SolutionFormat => 'text',
	reducers: {
		setSolutionFormat: (_state, action: PayloadAction<SolutionFormat>) =>
			action.payload,
	},
});

export const { setSolutionFormat } = slice.actions;
export const solutionFormatReducer = slice.reducer;
