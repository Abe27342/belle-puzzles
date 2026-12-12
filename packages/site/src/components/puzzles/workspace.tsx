import * as React from 'react';
import type { IPuzzlehunt, Puzzle } from '@belle-puzzles/puzzlehunt-model';
import { Link, useParams } from 'react-router-dom';
import { useDocumentTitle } from '../../useDocumentTitle';
import { ErrorMessage } from '../errorMessage';
import { useHuntEditing } from './huntEditing';
import { HuntSaveStatus } from './huntSaveStatus';
import { useHuntSession } from './huntSession';
import { httpsUrl } from './httpsUrl';
import { useWorkspaceFavicon } from './useWorkspaceFavicon';
import { PuzzleSwitcher } from './puzzleSwitcher';
import { WorkspaceIcon } from './workspaceIcon';
import { WorkspaceMore } from './workspaceMore';
import { WorkspacePullDown } from './workspacePullDown';
import './workspace.css';

export function WorkspaceRoute() {
	useWorkspaceFavicon();
	const { guildId, puzzleId } = useParams();
	const { puzzlehunt, loadError } = useHuntSession();
	const huntPath = `/hunt/${encodeURIComponent(guildId)}`;
	if (!puzzlehunt || loadError)
		return (
			<main className="site-page">
				{loadError ? (
					<ErrorMessage>{loadError}</ErrorMessage>
				) : (
					<p role="status">Loading puzzlehunt...</p>
				)}
			</main>
		);
	const puzzle = Array.from(puzzlehunt.puzzles).find(
		(p) => p.id === puzzleId
	);
	if (!puzzle)
		return (
			<main className="site-page">
				<ErrorMessage>
					Puzzle not found in this hunt.{' '}
					<Link to={huntPath}>Open hunt</Link>
				</ErrorMessage>
			</main>
		);
	return (
		<Workspace
			key={puzzle.id}
			hunt={puzzlehunt}
			puzzle={puzzle}
			huntPath={huntPath}
			guildId={guildId}
		/>
	);
}

function Workspace({
	hunt,
	puzzle,
	huntPath,
	guildId,
}: {
	hunt: IPuzzlehunt;
	puzzle: Puzzle;
	huntPath: string;
	guildId: string;
}) {
	const { postgresModel, navigationBlocked } = useHuntSession();
	useDocumentTitle(puzzle.name);
	const { openSolve, overlay, canEdit } = useHuntEditing(
		hunt,
		hunt.view,
		postgresModel
	);
	const toolbar = React.useRef<HTMLDetailsElement>(null);
	const frame = React.useRef<HTMLIFrameElement>(null);
	const reveal = React.useCallback(() => {
		if (toolbar.current) toolbar.current.open = true;
	}, []);
	const url = httpsUrl(puzzle.url);
	const sheet =
		puzzle.sheetId &&
		`https://docs.google.com/spreadsheets/d/${encodeURIComponent(
			puzzle.sheetId
		)}/edit`;
	React.useEffect(() => {
		if (!sheet) return;
		// Clicks inside Sheets don't bubble out. Check where focus settled after
		// the parent window blurs; never put a click-catching layer over the frame.
		let timer: number;
		const onBlur = () => {
			if (!toolbar.current?.open) return;
			timer = window.setTimeout(() => {
				if (document.activeElement === frame.current && toolbar.current)
					toolbar.current.open = false;
			}, 0);
		};
		window.addEventListener('blur', onBlur);
		return () => {
			window.removeEventListener('blur', onBlur);
			window.clearTimeout(timer);
		};
	}, [sheet]);
	const identity = (
		<>
			<WorkspaceIcon name="puzzle" />
			<span>{puzzle.name}</span>
		</>
	);
	const controls = (
		<div className="workspace-controls">
			<Link
				className="workspace-action"
				to={huntPath}
				aria-label="Back to hunt"
			>
				<WorkspaceIcon name="back" />
			</Link>
			<PuzzleSwitcher
				hunt={hunt}
				puzzleId={puzzle.id}
				beforeOpen={reveal}
				shortcutEnabled={!overlay}
			/>
			{url ? (
				<a
					className="workspace-action workspace-identity"
					href={url}
					target="_blank"
					rel="noreferrer"
					title="Open original puzzle"
				>
					{identity}
				</a>
			) : (
				<span className="workspace-identity">{identity}</span>
			)}
			{puzzle.answer && (
				<span role="status" className="workspace-answer">
					Answer: {puzzle.answer}
				</span>
			)}
			<WorkspaceMore
				puzzle={puzzle}
				guildId={guildId}
				canEdit={canEdit}
				onSolve={(trigger) => openSolve(puzzle, trigger)}
			/>
		</div>
	);
	return (
		<main className="puzzle-workspace">
			{sheet ? (
				<>
					<WorkspacePullDown toolbar={toolbar}>
						{controls}
					</WorkspacePullDown>
					<iframe
						ref={frame}
						title={`${puzzle.name} spreadsheet`}
						src={sheet}
						onFocus={() => {
							if (toolbar.current) toolbar.current.open = false;
						}}
					/>
				</>
			) : (
				<>
					<header>{controls}</header>
					<p>No spreadsheet associated with this puzzle yet.</p>
				</>
			)}
			{postgresModel && (
				<HuntSaveStatus
					model={postgresModel}
					navigationBlocked={navigationBlocked}
				/>
			)}
			{overlay}
		</main>
	);
}
