import * as React from 'react';
import { useLocation } from 'react-router-dom';
import type {
	IPuzzlehunt,
	PuzzlehuntView,
} from '@belle-puzzles/puzzlehunt-model';
import { Button, Skeleton } from '../../fast';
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

const compactHuntQuery = '(max-width: 48rem)';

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
	const [compact, setCompact] = React.useState(
		() => window.matchMedia(compactHuntQuery).matches
	);
	const [optionsOpen, setOptionsOpen] = React.useState(false);
	const optionsId = React.useId();
	const optionsToggle = React.useRef<HTMLButtonElement>(null);
	React.useEffect(() => {
		const media = window.matchMedia(compactHuntQuery);
		const update = () => setCompact(media.matches);
		update();
		media.addEventListener('change', update);
		return () => media.removeEventListener('change', update);
	}, []);
	const { filter, ...tree } = useHuntTreeSearch(
		snapshot,
		view,
		initialRoundId
	);
	const { overlay, openRootRound, ...menus } = useHuntEditing(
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

	function closeOptions() {
		setOptionsOpen(false);
		optionsToggle.current?.focus();
	}
	const viewSwitch = (
		<div role="group" aria-label="Puzzle view" className="hunt-view-switch">
			{(['tree', 'recent'] as const).map((choice) => (
				<button
					key={choice}
					type="button"
					aria-pressed={view === choice}
					onClick={() => {
						setView(choice);
						if (compact) closeOptions();
					}}
				>
					{choice === 'tree' ? 'Round tree' : 'Recent status changes'}
				</button>
			))}
		</div>
	);
	return (
		<>
			<header
				className="hunt-overview-heading"
				onKeyDown={(event) => {
					if (compact && optionsOpen && event.key === 'Escape') {
						event.preventDefault();
						closeOptions();
					}
				}}
			>
				<h1>{name}</h1>
				{compact && (
					<button
						ref={optionsToggle}
						className="hunt-options-toggle"
						type="button"
						aria-expanded={optionsOpen}
						aria-controls={optionsId}
						onClick={() => setOptionsOpen(!optionsOpen)}
					>
						Hunt options
					</button>
				)}
				<div
					id={optionsId}
					className="hunt-overview-actions"
					hidden={compact && !optionsOpen}
				>
					{compact && viewSwitch}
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
					<Button
						appearance="accent"
						aria-haspopup="dialog"
						disabled={!menus.canEdit}
						onClick={(event) => {
							event.stopPropagation();
							// Keep the return-focus target visible even if the dialog opens on desktop and closes on mobile.
							setOptionsOpen(true);
							openRootRound(event.currentTarget);
						}}
					>
						Add top-level round
					</Button>
				</div>
			</header>
			<div ref={controls} className="hunt-overview-controls">
				<PuzzleFilter {...filter} shortcutEnabled={!overlay} />
				{!compact && viewSwitch}
			</div>
			{compact && view === 'recent' && (
				<h2 className="hunt-view-heading">Recent status changes</h2>
			)}
			<HuntTree {...tree} guildId={guildId} view={view} menus={menus} />
			{overlay}
		</>
	);
}
