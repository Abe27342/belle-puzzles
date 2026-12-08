import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import './css/servers.css';
import { createAddBotToServerUrl, getDiscordUser } from '../store/auth';
import { Button, Card, Combobox, Option, Toolbar } from '../fast';
import { skipToken } from '@reduxjs/toolkit/dist/query';
import { useGetMutualGuildsQuery } from '../services/belleBotApi';
import { useAppSelector } from '../store/hooks';
import { useIsLoggedIn } from './login';
import { setPostRedirectPath } from '../redirect';

function onAddToNew() {
	setPostRedirectPath(window.location.pathname);
	window.location.href = createAddBotToServerUrl();
}

const queryOptions = {
	pollingInterval: 5 * 60 * 1000 /* milliseconds */,
	refetchOnMountOrArgChange: 20 /* seconds */,
};

export const Servers: React.FC = () => {
	const isLoggedIn = useIsLoggedIn();
	const owner = useAppSelector((state) => getDiscordUser(state)?.id);
	const {
		currentData: mutualGuildData,
		isLoading,
		error,
		isUninitialized,
		refetch,
	} = useGetMutualGuildsQuery(
		isLoggedIn && owner ? owner : skipToken,
		queryOptions
	);
	const { mutualGuilds: guilds } = mutualGuildData ?? { mutualGuilds: [] };

	const navigate = useNavigate();
	const onClick = React.useCallback(
		(event: React.MouseEvent) => {
			navigate(`/hunt/${(event.target as any).value}`);
		},
		[navigate]
	);

	const errorMessage =
		error && !isLoading ? getMessageFromError(error) : undefined;
	const content = (
		<Combobox>
			{errorMessage}
			{isLoading || isUninitialized ? (
				<div>Loading...</div>
			) : (
				guilds.map(({ id, name }) => (
					<Option key={id} value={id} onClick={onClick}>
						{name}
					</Option>
				))
			)}
		</Combobox>
	);

	return (
		<div id="servers" className="page-body">
			<Card style={{ contain: 'none' }}>
				<h1>Select hunt</h1>
				<div>{content}</div>
				<div>
					...or add Belle to a new server to get started on a new
					puzzle hunt.
				</div>

				<div>
					<Toolbar>
						<Button onClick={onAddToNew}>Create new hunt</Button>
						<Button
							disabled={isUninitialized}
							onClick={() => refetch()}
						>
							Refresh server list
						</Button>
					</Toolbar>
				</div>
			</Card>
		</div>
	);
};

function getMessageFromError(error: any): string {
	const extractedMessage = error?.message ?? error?.toString();
	const objToString = `${{}}`;
	return extractedMessage !== objToString
		? extractedMessage
		: 'Something went wrong. Please try again.';
}
