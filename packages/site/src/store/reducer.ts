import { combineReducers } from '@reduxjs/toolkit';
import { authReducer } from './auth';
import { belleBotApi } from '../services/belleBotApi';
import { solutionFormatReducer } from './solutionFormat';

export const rootReducer = combineReducers({
	auth: authReducer,
	solutionFormat: solutionFormatReducer,
	[belleBotApi.reducerPath]: belleBotApi.reducer,
});
