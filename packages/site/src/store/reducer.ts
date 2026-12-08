import { combineReducers } from '@reduxjs/toolkit';
import { authReducer } from './auth';
import { discordApi } from '../services/discordApi';
import { belleBotApi } from '../services/belleBotApi';
import { solutionFormatReducer } from './solutionFormat';

export const rootReducer = combineReducers({
	auth: authReducer,
	solutionFormat: solutionFormatReducer,
	[discordApi.reducerPath]: discordApi.reducer,
	[belleBotApi.reducerPath]: belleBotApi.reducer,
});
