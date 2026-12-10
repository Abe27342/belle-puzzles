import * as React from 'react';
import './huntOverview.css';
import { useParams } from 'react-router-dom';
import { Anchor, Skeleton, TreeView, Card, Toolbar, Button } from '../../fast';
import { useEditingUI } from './huntEditing';
import { HuntSaveStatus } from './huntSaveStatus';
import { useHuntSession } from './huntSession';
import { PuzzleTree, MostRecentlyUsed } from './huntTree';
import loadingPuzzlehuntUrl from './assets/loading-puzzlehunt.svg';
import libraLogoUrl from './assets/libralogo.png';

export const Puzzles: React.FC = () => {
	const { guildId } = useParams() as { guildId: string };
	const {
		puzzlehunt,
		name,
		googleFolderId,
		loadError,
		postgresModel,
		navigationBlocked,
	} = useHuntSession();
	const canEdit = () => !!puzzlehunt && !postgresModel?.isPending;

	const [sortByStatus, setSortByStatus] = React.useState(false);

	const rounds = Array.from(puzzlehunt?.rounds ?? []);
	rounds.sort((a, b) => a.name.localeCompare(b.name));
	const { onContextMenu, ui } = useEditingUI(
		puzzlehunt,
		canEdit,
		postgresModel
	);
	return (
		<>
			<div id="puzzles" className="page-body">
				<Card>
					<img id="libralogo" src={libraLogoUrl} />
					{!puzzlehunt && !loadError && <LoadingSkeleton />}
					{loadError && <p role="alert">{loadError}</p>}
					{postgresModel && (
						<HuntSaveStatus
							postgresModel={postgresModel}
							navigationBlocked={navigationBlocked}
						/>
					)}
					{puzzlehunt && (
						<>
							<h1>{name}</h1>
							<p style={{ width: '50%' }}>
								This page contains a tree view of all the
								puzzles in this hunt along with links to
								associated resources. You can create new rounds
								or puzzles by right-clicking on the parent and
								using the context menu.
							</p>
							<Toolbar>
								<Anchor
									href={`https://drive.google.com/drive/folders/${googleFolderId}`}
									target="_blank"
								>
									Google Drive Puzzle Folder
								</Anchor>
								<Anchor
									href={`discord://discord.com/channels/${guildId}`}
									target="_blank"
								>
									Discord Server
								</Anchor>
								<Button
									onClick={() => {
										setSortByStatus((status) => !status);
									}}
								>
									{sortByStatus
										? 'Switch to tree view'
										: 'Switch to most recent status change view'}
								</Button>
							</Toolbar>
							{rounds.length === 0 && <div>No puzzles yet!</div>}
							<TreeView
								className="puzzle-view"
								onContextMenu={
									canEdit() ? onContextMenu : undefined
								}
							>
								{!sortByStatus &&
									rounds.map((round) => (
										<PuzzleTree
											puzzleObj={round}
											key={round.id}
											guildId={guildId}
										/>
									))}
								{/* The abstractions around MRU here are tech debt and should be revisited before doing much more */}
								{sortByStatus && (
									<MostRecentlyUsed
										puzzlehunt={puzzlehunt}
										guildId={guildId}
									/>
								)}
							</TreeView>
						</>
					)}
				</Card>
			</div>
			{ui}
		</>
	);
};

const LoadingSkeleton: React.FC = () => {
	const [visibility, setVisibility] = React.useState<'hidden' | undefined>(
		'hidden'
	);
	React.useEffect(() => {
		let isActive = true;
		// Arbitrary timeout to prevent showing loading UI on fast networks / transitions.
		// This also fixes an ugly flickering where the svg mask hasn't loaded yet.
		setTimeout(() => {
			if (isActive) {
				setVisibility(undefined);
			}
		}, 750);
		return () => {
			isActive = false;
		};
	}, []);
	return (
		<Skeleton
			className="card-pattern"
			style={{
				width: '600px',
				height: '480px',
				visibility,
			}}
			pattern={loadingPuzzlehuntUrl}
			shimmer
		/>
	);
};
