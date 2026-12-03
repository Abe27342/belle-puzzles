import { Link, useParams } from 'react-router-dom';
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
	const huntPath = `/hunt/${encodeURIComponent(guildId)}`;
	if (loadError) return <p role="alert">{loadError}</p>;
	if (!puzzlehunt) return <p role="status">Loading puzzlehunt...</p>;
	const puzzle = Array.from(puzzlehunt.puzzles).find(
		(p) => p.id === puzzleId
	);
	if (!puzzle)
		return (
			<p role="alert">
				Puzzle not found in this hunt.{' '}
				<Link to={huntPath}>Open hunt</Link>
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
				<Link
					to={huntPath}
					aria-label="Back to hunt"
					title="Back to hunt"
				>
					<svg
						aria-hidden="true"
						width="24"
						height="24"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="2"
					>
						<path d="M20 12H4m7-7-7 7 7 7" />
					</svg>
				</Link>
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
