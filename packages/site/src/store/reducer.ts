import { combineReducers } from '@reduxjs/toolkit';
import { authReducer } from './auth';
import { belleBotApi } from '../services/belleBotApi';
import { solutionFormatReducer } from './solutionFormat';
import { themeReducer } from './theme';

export const rootReducer = combineReducers({
	auth: authReducer,
	solutionFormat: solutionFormatReducer,
	theme: themeReducer,
	[belleBotApi.reducerPath]: belleBotApi.reducer,
});
