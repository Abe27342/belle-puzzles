import * as React from 'react';
import type { IPuzzlehunt, Puzzle } from '@belle-puzzles/puzzlehunt-model';
import { Link, useParams } from 'react-router-dom';
import { useHuntEditing } from './huntEditing';
import { HuntSaveStatus } from './huntSaveStatus';
import { useHuntSession } from './huntSession';
import { httpsUrl } from './httpsUrl';
import { PuzzleSwitcher } from './puzzleSwitcher';
import { WorkspaceIcon } from './workspaceIcon';
import { WorkspaceMore } from './workspaceMore';
import './workspace.css';

export function WorkspaceRoute() {
	const { guildId, puzzleId } = useParams();
	const { puzzlehunt, loadError } = useHuntSession();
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
	const { openSolve, overlay, canEdit } = useHuntEditing(
		hunt,
		hunt.view,
		postgresModel
	);
	const toolbar = React.useRef<HTMLDetailsElement>(null);
	const handle = React.useRef<HTMLElement>(null);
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
			{postgresModel && (
				<HuntSaveStatus
					model={postgresModel}
					navigationBlocked={navigationBlocked}
				/>
			)}
		</div>
	);
	return (
		<main className="puzzle-workspace">
			{sheet ? (
				<>
					<header className="workspace-overlay">
						<details
							ref={toolbar}
							onKeyDown={(event) => {
								if (
									event.key !== 'Escape' ||
									!event.currentTarget.open ||
									event.currentTarget.querySelector(
										'dialog[open]'
									)
								)
									return;
								event.preventDefault();
								event.currentTarget.open = false;
								handle.current.focus();
							}}
						>
							<summary
								ref={handle}
								aria-label="Belle workspace controls"
							>
								Belle
							</summary>
							{controls}
						</details>
					</header>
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
			{overlay}
		</main>
	);
}
