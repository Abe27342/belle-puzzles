import { createContext, useContext } from 'react';
import type { IPuzzlehunt } from '@belle-puzzles/puzzlehunt-model';
import type { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';

export interface HuntData {
	postgresModel?: PuzzlehuntModel;
	getAuthenticatedOwner?: () => string | undefined;
	navigationBlocked?: boolean;
	puzzlehunt?: IPuzzlehunt;
	loadError?: string;
	googleFolderId?: string;
	name?: string;
}

// Keep the context identity stable when Vite reloads the route components.
export const HuntContext = createContext<HuntData | undefined>(undefined);

export function useHuntSession() {
	const hunt = useContext(HuntContext);
	if (!hunt) {
		throw new Error('useHuntSession requires a hunt route.');
	}
	return hunt;
}
