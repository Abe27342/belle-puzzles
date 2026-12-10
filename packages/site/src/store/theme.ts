import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type ThemePreference = 'system' | 'light' | 'dark';

const slice = createSlice({
	name: 'theme',
	initialState: (): ThemePreference => 'system',
	reducers: {
		setTheme: (_state, action: PayloadAction<ThemePreference>) =>
			action.payload,
	},
});

export const { setTheme } = slice.actions;
export const themeReducer = slice.reducer;
