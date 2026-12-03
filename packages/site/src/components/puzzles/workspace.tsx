import * as React from 'react';
import { useParams } from 'react-router-dom';
import { useHuntSession } from './puzzles';
import './workspace.css';

function httpsUrl(value: string) {
	try {
		const url = new URL(value);
		return url.protocol === 'https:' && !url.username && !url.password
			? url.href
			: undefined;
	} catch (error) {
		if (error instanceof TypeError) return undefined;
		throw error;
	}
}

export function WorkspaceRoute() {
	const { guildId, puzzleId } = useParams();
	const { puzzlehunt, loadError } = useHuntSession(guildId);
	// A client-side return from login can retain the original document's
	// isolation headers. A document request applies the workspace policy.
	React.useEffect(function loadWorkspaceDocument() {
		if (!window.crossOriginIsolated) return;
		const navigation = performance.getEntriesByType('navigation')[0];
		if (
			navigation &&
			!new URL(navigation.name).pathname.startsWith('/workspace/')
		) {
			location.reload();
		}
	}, []);
	if (loadError) return <p role="alert">{loadError}</p>;
	if (!puzzlehunt) return <p role="status">Loading puzzlehunt...</p>;
	const puzzle = Array.from(puzzlehunt.puzzles).find(
		(p) => p.id === puzzleId
	);
	if (!puzzle)
		return (
			<p role="alert">
				Puzzle not found in this hunt.{' '}
				<a href={`/hunt/${encodeURIComponent(guildId)}`}>Open hunt</a>
			</p>
		);
	const url = httpsUrl(puzzle.url);
	const sheet =
		puzzle.sheetId &&
		`https://docs.google.com/spreadsheets/d/${encodeURIComponent(
			puzzle.sheetId
		)}/edit`;
	return (
		<main className="puzzle-workspace">
			<header>
				<strong>{puzzle.name}</strong>
				{puzzle.answer && (
					<span role="status">Solved: {puzzle.answer}</span>
				)}
				{url ? (
					<a href={url} target="_blank" rel="noreferrer">
						Open puzzle
					</a>
				) : (
					<span>No HTTPS puzzle link</span>
				)}
				{sheet && (
					<a href={sheet} target="_blank" rel="noreferrer">
						Open sheet in tab
					</a>
				)}
				{puzzle.discord && (
					<a
						href={`https://discord.com/channels/${guildId}/${puzzle.discord.channelId}`}
						target="_blank"
						rel="noreferrer"
					>
						Open chat
					</a>
				)}
			</header>
			{sheet ? (
				<iframe title={`${puzzle.name} spreadsheet`} src={sheet} />
			) : (
				<p>No spreadsheet associated with this puzzle yet.</p>
			)}
		</main>
	);
}
