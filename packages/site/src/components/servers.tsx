import * as React from 'react';
import { Link } from 'react-router-dom';
import './css/servers.css';
import { createAddBotToServerUrl, getDiscordUserId } from '../store/auth';
import { Button } from '../fast';
import { ErrorMessage } from './errorMessage';
import { skipToken } from '@reduxjs/toolkit/dist/query';
import {
	useGetMutualGuildsQuery,
	type MutualGuild,
} from '../services/belleBotApi';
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

function ServerList({ guilds }: { guilds: MutualGuild[] }) {
	const [query, setQuery] = React.useState('');
	const needle = query.trim().toLowerCase();
	const matches = guilds.filter(({ name }) =>
		name.toLowerCase().includes(needle)
	);
	if (!guilds.length) {
		return (
			<p>No shared servers yet. Add Belle to a server to start a hunt.</p>
		);
	}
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
					{matches.map((guild) => (
						<li key={guild.id}>
							<Link to={`/hunt/${encodeURIComponent(guild.id)}`}>
								<GuildIcon {...guild} />
								{guild.name}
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

function GuildIcon({ id, name, icon }: MutualGuild) {
	const [failedSrc, setFailedSrc] = React.useState<string>();
	const src = icon
		? `https://cdn.discordapp.com/icons/${encodeURIComponent(
				id
		  )}/${encodeURIComponent(icon)}.png?size=64`
		: undefined;
	return (
		<span className="server-picker-icon" aria-hidden="true">
			{src && src !== failedSrc ? (
				<img
					alt=""
					crossOrigin="anonymous"
					loading="lazy"
					src={src}
					onError={() => setFailedSrc(src)}
				/>
			) : (
				name.match(/[\p{L}\p{N}]/u)?.[0].toUpperCase() ?? '#'
			)}
		</span>
	);
}
