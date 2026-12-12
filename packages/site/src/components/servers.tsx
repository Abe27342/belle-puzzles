import * as React from 'react';
import { Link } from 'react-router-dom';
import './css/servers.css';
import { createAddBotToServerUrl, getDiscordUserId } from '../store/auth';
import { Button } from '../fast';
import { ErrorMessage } from './errorMessage';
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
	const userId = useAppSelector(getDiscordUserId);
	const {
		currentData: mutualGuildData,
		error,
		isUninitialized,
		refetch,
	} = useGetMutualGuildsQuery(
		isLoggedIn && userId ? userId : skipToken,
		queryOptions
	);
	return (
		<main className="site-page">
			<h1>Select hunt</h1>
			<p>Choose a Discord server to open its hunt.</p>
			{error && (
				<ErrorMessage>
					Couldn't load the server list. Use Refresh server list to
					try again.
				</ErrorMessage>
			)}
			{mutualGuildData ? (
				<ServerList
					key={userId}
					guilds={mutualGuildData.mutualGuilds}
				/>
			) : !error ? (
				<p role="status">Loading servers...</p>
			) : null}
			<div className="server-actions">
				<Button disabled={isUninitialized} onClick={() => refetch()}>
					Refresh server list
				</Button>
				<Button appearance="accent" onClick={onAddToNew}>
					Create new hunt
				</Button>
			</div>
		</main>
	);
};

function ServerList({ guilds }: { guilds: { id: string; name: string }[] }) {
	const [query, setQuery] = React.useState('');
	const needle = query.trim().toLowerCase();
	const matches = guilds.filter(({ name }) =>
		name.toLowerCase().includes(needle)
	);
	if (!guilds.length)
		return (
			<p>No shared servers yet. Add Belle to a server to start a hunt.</p>
		);
	return (
		<div className="site-panel server-picker">
			<label>
				Search servers
				<input
					className="site-edit-field"
					type="search"
					value={query}
					onChange={(e) => setQuery(e.target.value)}
				/>
			</label>
			{matches.length ? (
				<ul>
					{matches.map(({ id, name }) => (
						<li key={id}>
							<Link to={`/hunt/${encodeURIComponent(id)}`}>
								{name}
							</Link>
						</li>
					))}
				</ul>
			) : (
				<p role="status">No servers match your search.</p>
			)}
		</div>
	);
}
