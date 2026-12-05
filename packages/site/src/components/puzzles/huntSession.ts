import { createContext, useContext } from 'react';
import type { IPuzzlehunt } from '@belle-puzzles/puzzlehunt-model';
import type { usePuzzlehunt } from './usePuzzlehunt';

export interface HuntData {
	local?: ReturnType<typeof usePuzzlehunt>;
	puzzlehunt?: IPuzzlehunt;
	loadError?: string;
	googleFolderId?: string;
	name?: string;
}

// Keep the context identity stable when Vite reloads the route components.
export const HuntContext = createContext<HuntData | undefined>(undefined);

export function useHuntSession() {
	const hunt = useContext(HuntContext);
	if (!hunt) throw new Error('useHuntSession requires a hunt route.');
	return hunt;
}
