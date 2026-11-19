import * as React from 'react';
import { useStore } from 'react-redux';
import { Outlet, useParams } from 'react-router-dom';
import type { IPuzzlehunt } from '@belle-puzzles/puzzlehunt-model';
import { loadExistingPuzzlehunt } from '@belle-puzzles/puzzlehunt-model/fluid';
import { useGetPuzzlehuntContextQuery } from '../../services/belleBotApi';
import type { AppStore } from '../../store/store';
import { createClient } from './connection';
import { usePuzzlehunt } from './usePuzzlehunt';

interface HuntData {
	local?: ReturnType<typeof usePuzzlehunt>;
	puzzlehunt?: IPuzzlehunt;
	loadError?: string;
	googleFolderId?: string;
	name?: string;
}

const HuntContext = React.createContext<HuntData | undefined>(undefined);

export function useHuntSession() {
	const hunt = React.useContext(HuntContext);
	if (!hunt) throw new Error('useHuntSession requires a hunt route.');
	return hunt;
}

export function HuntRoute() {
	return import.meta.env.MODE === 'local-postgres' &&
		!import.meta.env.PROD ? (
		<LocalHuntRoute />
	) : (
		<FluidHuntRoute />
	);
}

function LocalHuntRoute() {
	const { guildId } = useParams();
	const hunt = usePuzzlehunt(guildId);
	const descriptor = hunt.loaded?.descriptor;
	return (
		<HuntContext.Provider
			value={{
				local: hunt,
				puzzlehunt: hunt.loaded?.model,
				loadError: hunt.error,
				name: descriptor?.name,
				googleFolderId:
					descriptor?.backend === 'postgres'
						? descriptor.configuration.googleFolderId
						: descriptor?.googleFolderId,
			}}
		>
			<Outlet />
		</HuntContext.Provider>
	);
}

function FluidHuntRoute() {
	const { guildId } = useParams();
	const { currentData, isError, error } = useGetPuzzlehuntContextQuery(
		{ guildId },
		{
			refetchOnMountOrArgChange: 10 /* seconds */,
			// Also keeps belle-bot watching the document for changes.
			pollingInterval: 1000 * 60 * 5,
		}
	);
	const loadError = isError
		? error && 'status' in error && error.status === 404
			? 'Puzzlehunt not found.'
			: `Error loading puzzlehunt content: ${
					error && 'message' in error
						? error.message
						: JSON.stringify(error)
			  }`
		: undefined;
	if (currentData?.backend === 'postgres') {
		return (
			<HuntSessionProvider loadError="HTTP puzzlehunts require local-postgres development mode." />
		);
	}
	return (
		<HuntSessionProvider
			key={currentData?.fluidFileId}
			fileId={currentData?.fluidFileId}
			name={currentData?.name}
			googleFolderId={currentData?.googleFolderId}
			loadError={loadError}
		/>
	);
}

function HuntSessionProvider({
	fileId,
	name,
	googleFolderId,
	loadError,
}: Omit<HuntData, 'puzzlehunt'> & { fileId?: string }) {
	const store: AppStore = useStore();
	const [puzzlehunt, setPuzzlehunt] = React.useState<IPuzzlehunt>();
	const [sessionError, setSessionError] = React.useState<string>();
	const [, notifyModelChange] = React.useReducer(
		(revision: number) => revision + 1,
		0
	);

	React.useEffect(
		function openHuntSession() {
			if (!fileId) return;
			let active = true;
			let dispose: (() => void) | undefined;
			async function open() {
				const authInfo = store.getState().auth.aad;
				const client = await createClient({
					userId: authInfo.userId,
					userName: authInfo.userDetails,
				});
				if (!active) return;
				const session = await loadExistingPuzzlehunt(client, fileId);
				if (!active) {
					session.close();
					return;
				}
				const updateLifecycle = () => {
					const { state } = session;
					if (state.status === 'open') {
						setPuzzlehunt(session.puzzlehunt);
					} else {
						setPuzzlehunt(undefined);
						setSessionError(
							state.status === 'failed'
								? state.error.message
								: 'Puzzlehunt session closed.'
						);
					}
				};
				const unsubscribe =
					session.puzzlehunt.subscribe(notifyModelChange);
				const unsubscribeLifecycle =
					session.subscribeLifecycle(updateLifecycle);
				updateLifecycle();
				dispose = () => {
					unsubscribe();
					unsubscribeLifecycle();
					void session.puzzlehunt
						.flush()
						.finally(() => session.close())
						.catch((error) => {
							console.error('Failed to save puzzlehunt.', error);
						});
				};
			}
			open().catch((error: unknown) => {
				console.error('Failed to load puzzlehunt.', error);
				if (active)
					setSessionError(
						error instanceof Error ? error.message : String(error)
					);
			});
			return () => {
				active = false;
				dispose?.();
			};
		},
		[fileId, store]
	);

	return (
		<HuntContext.Provider
			value={{
				puzzlehunt,
				name,
				googleFolderId,
				loadError: sessionError ?? loadError,
			}}
		>
			<Outlet />
		</HuntContext.Provider>
	);
}
