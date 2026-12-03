import * as React from 'react';
import type { Puzzle } from '@belle-puzzles/puzzlehunt-model';
import { useNavigate, useParams } from 'react-router-dom';
import { useHuntSession } from './puzzles';
import {
	sendWorkspaceCommand,
	useWorkspaceExtension,
	workspacePath,
} from './workspaceExtension';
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
	// OAuth or client-side navigation may have left us in the solver's isolated document.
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
	const puzzles = Array.from(puzzlehunt.puzzles);
	if (!puzzleId) return <PuzzlePicker guildId={guildId} puzzles={puzzles} />;
	const puzzle = puzzles.find((p) => p.id === puzzleId);
	if (!puzzle)
		return (
			<p role="alert">
				Puzzle not found in this hunt.{' '}
				<a href={`/hunt/${encodeURIComponent(guildId)}`}>Open hunt</a>
			</p>
		);
	return <PuzzleWorkspace key={puzzleId} guildId={guildId} puzzle={puzzle} />;
}

function PuzzlePicker({
	guildId,
	puzzles,
}: {
	guildId: string;
	puzzles: Puzzle[];
}) {
	const navigate = useNavigate();
	const { status, error, setError } = useWorkspaceExtension();
	const [source, setSource] = React.useState<string>();
	React.useEffect(
		function requestSourceTab() {
			if (status)
				sendWorkspaceCommand('source').then(
					(r) => setSource(r.sourceUrl),
					(e) => setError(String(e))
				);
		},
		[status, setError]
	);
	const sourceUrl = source && httpsUrl(source);
	// Preserve query and fragment: some hunts use them to identify different puzzles.
	const matches = sourceUrl
		? puzzles.filter((p) => httpsUrl(p.url) === sourceUrl)
		: [];
	const matchId = matches.length === 1 ? matches[0].id : undefined;
	React.useEffect(
		function openUniqueMatch() {
			if (matchId)
				navigate(workspacePath(guildId, matchId), { replace: true });
		},
		[guildId, matchId, navigate]
	);
	return (
		<main className="page-body">
			<h1>Choose a puzzle to pair</h1>
			{error && <p role="alert">{error}</p>}
			{source && !matchId && (
				<p>
					{matches.length
						? 'Several puzzles match this URL.'
						: 'No puzzle matches this URL.'}{' '}
					Choose the intended puzzle below.
				</p>
			)}
			{!puzzles.length && <p>No puzzles in this hunt yet.</p>}
			<ul>
				{(matches.length ? matches : puzzles).map((p) => (
					<li key={p.id}>
						<a href={workspacePath(guildId, p.id)}>{p.name}</a>
					</li>
				))}
			</ul>
		</main>
	);
}

function PuzzleWorkspace({
	guildId,
	puzzle,
}: {
	guildId: string;
	puzzle: Puzzle;
}) {
	const { status, error, setError } = useWorkspaceExtension();
	const [paired, setPaired] = React.useState(false);
	const url = httpsUrl(puzzle.url);
	const sheet =
		puzzle.sheetId &&
		`https://docs.google.com/spreadsheets/d/${encodeURIComponent(
			puzzle.sheetId
		)}/edit`;
	const pair = React.useCallback(async () => {
		try {
			setError(undefined);
			await sendWorkspaceCommand('pair', url);
			setPaired(true);
		} catch (err) {
			setPaired(false);
			setError(String(err));
		}
	}, [url, setError]);
	React.useEffect(
		function pairWorkspaceOnOpen() {
			if (status) void pair();
		},
		[pair, status]
	);
	async function control(type: 'switch' | 'layout') {
		try {
			setError(undefined);
			await sendWorkspaceCommand(type);
		} catch (err) {
			setError(String(err));
			setPaired(false);
		}
	}
	return (
		<main className="puzzle-workspace">
			<header>
				<strong>{puzzle.name}</strong>
				{puzzle.answer && (
					<span role="status">Solved: {puzzle.answer}</span>
				)}
				{paired ? (
					<button onClick={() => control('switch')}>
						Switch to puzzle
					</button>
				) : url ? (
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
				{status && !paired && (
					<button onClick={pair}>Pair with puzzle</button>
				)}
				{paired && status?.canSplit && (
					<button onClick={() => control('layout')}>
						Toggle split view
					</button>
				)}
			</header>
			{paired && (
				<small>
					To return from the puzzle, click the Belle Puzzles extension
					in Chrome's toolbar (pin it from the Extensions menu)
					{status?.switchShortcut ? (
						<>
							{' '}
							or press <kbd>{status.switchShortcut}</kbd>.
						</>
					) : (
						<>
							. Set a switch shortcut at{' '}
							<code>chrome://extensions/shortcuts</code>.
						</>
					)}
				</small>
			)}
			{error && <p role="alert">{error}</p>}
			{sheet ? (
				<iframe title={`${puzzle.name} spreadsheet`} src={sheet} />
			) : (
				<p>No spreadsheet associated with this puzzle yet.</p>
			)}
		</main>
	);
}
