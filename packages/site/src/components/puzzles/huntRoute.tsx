import * as React from 'react';
import { useStore } from 'react-redux';
import { Outlet, useParams } from 'react-router-dom';
import type { IPuzzlehunt } from '@belle-puzzles/puzzlehunt-model';
import { loadExistingPuzzlehunt } from '@belle-puzzles/puzzlehunt-model/fluid';
import { useGetPuzzlehuntContextQuery } from '../../services/belleBotApi';
import type { AppStore } from '../../store/store';
import { getDiscordToken } from '../../store/auth';
import { useAppSelector } from '../../store/hooks';
import { createClient } from './connection';
import { HuntContext, type HuntData } from './huntSession';
import { PostgresHuntProvider } from './postgresHuntProvider';

export function HuntRoute() {
	const { guildId } = useParams();
	const owner = useAppSelector((state) => state.auth.aad?.userId);
	const hasToken = useAppSelector((state) => Boolean(getDiscordToken(state)));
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
	if (!currentData) {
		return (
			<HuntContext.Provider value={{ loadError }}>
				<Outlet />
			</HuntContext.Provider>
		);
	}
	if (currentData.backend === 'postgres') {
		if (import.meta.env.MODE !== 'local-postgres' || import.meta.env.PROD)
			return (
				<p role="alert">
					HTTP puzzlehunts require local-postgres development mode.
				</p>
			);
		if (!owner || !hasToken)
			return <p role="alert">Sign in to open this hunt.</p>;
		return (
			<PostgresHuntProvider
				key={`${owner}:${guildId}:${currentData.huntId}`}
				descriptor={currentData}
				owner={owner}
			/>
		);
	}
	return (
		<FluidHuntProvider
			key={`${owner}:${guildId}:${currentData.fluidFileId}`}
			fileId={currentData.fluidFileId}
			name={currentData.name}
			googleFolderId={currentData.googleFolderId}
		/>
	);
}

function FluidHuntProvider({
	fileId,
	name,
	googleFolderId,
}: Pick<HuntData, 'name' | 'googleFolderId'> & { fileId: string }) {
	const store: AppStore = useStore();
	const [puzzlehunt, setPuzzlehunt] = React.useState<IPuzzlehunt>();
	const [sessionError, setSessionError] = React.useState<string>();
	const [, notifyModelChange] = React.useReducer(
		(revision: number) => revision + 1,
		0
	);

	React.useEffect(
		function openHuntSession() {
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
				loadError: sessionError,
			}}
		>
			<Outlet />
		</HuntContext.Provider>
	);
}
