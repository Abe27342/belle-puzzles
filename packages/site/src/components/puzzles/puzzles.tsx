import * as React from 'react';
import type {
	IPuzzlehunt,
	PuzzlehuntView,
} from '@belle-puzzles/puzzlehunt-model';
import { Skeleton } from '../../fast';
import { PuzzleFilter } from '../puzzleFilter';
import { useHuntEditing } from './huntEditing';
import { useHuntSession } from './huntSession';
import { HuntTree } from './huntTree';
import type { HuntTreeView } from './huntTreeProjection';
import { HuntSaveStatus } from './huntSaveStatus';
import './huntOverview.css';

export function Puzzles() {
	const { puzzlehunt, loadError, postgresModel, navigationBlocked } =
		useHuntSession();
	return (
		<main className="hunt-overview">
			{loadError && <p role="alert">{loadError}</p>}
			{!loadError && !puzzlehunt && <HuntOverviewSkeleton />}
			{postgresModel && (
				<HuntSaveStatus
					model={postgresModel}
					navigationBlocked={navigationBlocked}
				/>
			)}
			{puzzlehunt && (
				<HuntOverview
					puzzlehunt={puzzlehunt}
					snapshot={puzzlehunt.view}
				/>
			)}
		</main>
	);
}

function HuntOverviewSkeleton() {
	return (
		<div role="status" aria-label="Loading puzzlehunt">
			<div className="hunt-overview-skeleton" aria-hidden="true">
				<div className="hunt-overview-heading">
					<Skeleton className="hunt-skeleton-title" />
				</div>
				<Skeleton className="hunt-skeleton-filter" />
				<Skeleton className="hunt-skeleton-round" />
				<Skeleton className="hunt-skeleton-puzzle" />
				<Skeleton className="hunt-skeleton-puzzle" />
			</div>
		</div>
	);
}

function HuntOverview({
	puzzlehunt,
	snapshot,
}: {
	puzzlehunt: IPuzzlehunt;
	snapshot: PuzzlehuntView;
}) {
	const { guildId } = puzzlehunt;
	const { name, googleFolderId, postgresModel } = useHuntSession();
	const [query, setQuery] = React.useState('');
	const [view, setView] = React.useState<HuntTreeView>('tree');
	const { onContextMenu, overlay } = useHuntEditing(
		puzzlehunt,
		postgresModel
	);

	return (
		<>
			<header className="hunt-overview-heading">
				<h1>{name}</h1>
				<nav aria-label="Hunt resources">
					<a
						href={`https://drive.google.com/drive/folders/${googleFolderId}`}
						target="_blank"
						rel="noreferrer"
					>
						Google Drive Puzzle Folder
					</a>
					<a
						href={`discord://discord.com/channels/${guildId}`}
						target="_blank"
						rel="noreferrer"
					>
						Discord Server
					</a>
				</nav>
			</header>
			<div className="hunt-overview-controls">
				<PuzzleFilter
					value={query}
					onChange={setQuery}
					shortcutEnabled={!overlay}
				/>
				<div
					role="group"
					aria-label="Puzzle view"
					className="hunt-view-switch"
				>
					<button
						type="button"
						aria-pressed={view === 'tree'}
						onClick={() => setView('tree')}
					>
						Round tree
					</button>
					<button
						type="button"
						aria-pressed={view === 'recent'}
						onClick={() => setView('recent')}
					>
						Recent status changes
					</button>
				</div>
			</div>
			<p className="hunt-overview-help">
				Right-click a round or puzzle for editing options.
			</p>
			<HuntTree
				hunt={snapshot}
				showPending={!!postgresModel}
				guildId={guildId}
				query={query}
				view={view}
				onContextMenu={onContextMenu}
			/>
			{overlay}
		</>
	);
}
