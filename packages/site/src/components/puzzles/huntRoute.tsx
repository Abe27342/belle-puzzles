import { skipToken } from '@reduxjs/toolkit/query';
import { Outlet, useParams } from 'react-router-dom';
import { useGetPuzzlehuntContextQuery } from '../../services/belleBotApi';
import {
	getDiscordToken,
	getDiscordUserId,
	isLoggedIn,
} from '../../store/auth';
import { useAppSelector } from '../../store/hooks';
import { ErrorMessage } from '../errorMessage';
import { HuntContext } from './huntSession';
import { PostgresHuntProvider } from './postgresHuntProvider';

export function HuntRoute() {
	const { guildId } = useParams();
	const userId = useAppSelector(getDiscordUserId);
	const authenticated = useAppSelector(
		(state) => isLoggedIn(state) && Boolean(getDiscordToken(state))
	);
	const { currentData, isError, error } = useGetPuzzlehuntContextQuery(
		authenticated && userId && guildId ? { userId, guildId } : skipToken,
		{
			refetchOnMountOrArgChange: 10 /* seconds */,
			// SSE follows the open document; poll to discover a new active hunt.
			pollingInterval: 5 * 60 * 1000,
		}
	);
	if (!userId || !authenticated) {
		return <ErrorMessage>Sign in to open this hunt.</ErrorMessage>;
	}
	if (!currentData) {
		const loadError = isError
			? error && 'status' in error && error.status === 404
				? 'Puzzlehunt not found.'
				: `Error loading puzzlehunt content: ${
						error && 'message' in error
							? error.message
							: JSON.stringify(error)
				  }`
			: undefined;
		return (
			<HuntContext.Provider value={{ loadError }}>
				<Outlet />
			</HuntContext.Provider>
		);
	}
	return (
		<PostgresHuntProvider
			key={`${userId}:${guildId}:${currentData.huntId}`}
			descriptor={currentData}
			userId={userId}
		/>
	);
}
