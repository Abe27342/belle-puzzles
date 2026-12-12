import * as React from 'react';
import { useLocation } from 'react-router-dom';
import type {
	IPuzzlehunt,
	PuzzlehuntView,
} from '@belle-puzzles/puzzlehunt-model';
import { Skeleton } from '../../fast';
import { useDocumentTitle } from '../../useDocumentTitle';
import { PuzzleFilter } from '../puzzleFilter';
import { ErrorMessage } from '../feedback';
import { useHuntEditing } from './huntEditing';
import { useHuntSession } from './huntSession';
import { HuntTree } from './huntTree';
import { useHuntTreeSearch } from './useHuntTreeSearch';
import type { HuntTreeView } from './huntTreeProjection';
import { HuntSaveStatus } from './huntSaveStatus';
import './huntOverview.css';

export function Puzzles() {
	const { name, puzzlehunt, loadError, postgresModel, navigationBlocked } =
		useHuntSession();
	const { hash } = useLocation();
	const roundId = hash.startsWith('#round-obj-')
		? hash.slice('#round-obj-'.length)
		: undefined;
	useDocumentTitle(name);
	return (
		<main className="hunt-overview">
			{loadError && <ErrorMessage>{loadError}</ErrorMessage>}
			{!loadError && !puzzlehunt && <HuntOverviewSkeleton />}
			{postgresModel && (
				<HuntSaveStatus
					model={postgresModel}
					navigationBlocked={navigationBlocked}
				/>
			)}
			{puzzlehunt && (
				<HuntOverview
					key={`${puzzlehunt.guildId}:${roundId ?? ''}`}
					initialRoundId={roundId}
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
	initialRoundId,
}: {
	puzzlehunt: IPuzzlehunt;
	snapshot: PuzzlehuntView;
	initialRoundId?: string;
}) {
	const { guildId } = puzzlehunt;
	const { name, googleFolderId, postgresModel } = useHuntSession();
	const [view, setView] = React.useState<HuntTreeView>('tree');
	const { filter, ...tree } = useHuntTreeSearch(
		snapshot,
		view,
		initialRoundId
	);
	const { overlay, ...menus } = useHuntEditing(
		puzzlehunt,
		snapshot,
		postgresModel
	);
	const controls = React.useRef<HTMLDivElement>(null);
	React.useLayoutEffect(() => {
		// Keep keyboard scroll targets below the sticky controls, even when they wrap.
		const bar = controls.current;
		const overview = bar.parentElement;
		const measure = () => {
			overview.style.setProperty(
				'--hunt-controls-height',
				`${bar.getBoundingClientRect().height}px`
			);
		};
		measure();
		const observer =
			typeof ResizeObserver !== 'undefined'
				? new ResizeObserver(measure)
				: undefined;
		observer?.observe(bar, { box: 'border-box' });
		return () => {
			observer?.disconnect();
			overview.style.removeProperty('--hunt-controls-height');
		};
	}, []);
	React.useEffect(() => {
		if (initialRoundId)
			document
				.getElementById(`round-obj-${initialRoundId}`)
				?.scrollIntoView?.({ block: 'start' });
	}, [initialRoundId]);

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
			<div ref={controls} className="hunt-overview-controls">
				<PuzzleFilter {...filter} shortcutEnabled={!overlay} />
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
			<HuntTree {...tree} guildId={guildId} view={view} menus={menus} />
			{overlay}
		</>
	);
}
