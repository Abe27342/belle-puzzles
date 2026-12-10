import * as React from 'react';
import type {
	IPuzzlehunt,
	Puzzle,
	Round,
} from '@belle-puzzles/puzzlehunt-model';
import { Anchor, TreeItem } from '../../fast';
import { useHuntSession } from './huntSession';
import TimeAgo from './timeAgo';

type NodeContextMenu = (
	event: React.MouseEvent<HTMLElement>,
	node: Round | Puzzle
) => void;

const PuzzleObjCommonListItems: React.FC<{
	puzzleObj: Puzzle | Round;
	guildId: string;
}> = ({ puzzleObj, guildId }) => {
	const { name, url, type, discord: discordInfo } = puzzleObj;
	const { postgresModel } = useHuntSession();
	const channelId =
		type === 'puzzle'
			? discordInfo?.channelId
			: discordInfo?.indexChannelId;
	return (
		<>
			<div className="puzzle-or-round-info" />
			<p className="unselectable">{name}</p>
			<Anchor href={url} target="_blank">
				{type === 'puzzle' ? 'Puzzle' : 'Round'} Link
			</Anchor>
			{channelId && (
				<Anchor
					href={`discord://discord.com/channels/${guildId}/${channelId}`}
					target="_blank"
				>
					Discord
				</Anchor>
			)}
			{postgresModel && !channelId && <span>Discord pending</span>}
		</>
	);
};

const PuzzleListItems: React.FC<{
	puzzleObj: Puzzle;
	guildId: string;
}> = ({ puzzleObj, guildId }) => {
	const { postgresModel } = useHuntSession();
	return (
		<>
			<PuzzleObjCommonListItems puzzleObj={puzzleObj} guildId={guildId} />
			<Anchor
				href={`/hunt/${encodeURIComponent(
					guildId
				)}/puzzle/${encodeURIComponent(puzzleObj.id)}`}
			>
				Open sheet in Belle
			</Anchor>
			{puzzleObj.sheetId && (
				<Anchor
					href={`https://docs.google.com/spreadsheets/d/${puzzleObj.sheetId}`}
					target="_blank"
				>
					Spreadsheet
				</Anchor>
			)}
			{postgresModel && !puzzleObj.sheetId && (
				<span>Spreadsheet pending</span>
			)}
			{puzzleObj.answer && (
				<p className="unselectable">Answer: {puzzleObj.answer}</p>
			)}
			{puzzleObj.status &&
				puzzleObj.lastStatusUpdate &&
				!puzzleObj.answer && (
					<p>
						Status: "{puzzleObj.status}"{' '}
						<TimeAgo date={puzzleObj.lastStatusUpdate} />
					</p>
				)}
		</>
	);
};

const RoundListItems: React.FC<{
	puzzleObj: Round;
	guildId: string;
	onContextMenu?: NodeContextMenu;
}> = ({ puzzleObj, guildId, onContextMenu }) => {
	return (
		<>
			<PuzzleObjCommonListItems puzzleObj={puzzleObj} guildId={guildId} />
			{puzzleObj.children.map((child) => (
				<PuzzleTree
					puzzleObj={child}
					key={child.id}
					guildId={guildId}
					onContextMenu={onContextMenu}
				/>
			))}
		</>
	);
};

export const PuzzleTree: React.FC<{
	puzzleObj: Puzzle | Round;
	guildId: string;
	onContextMenu?: NodeContextMenu;
}> = ({ puzzleObj, guildId, onContextMenu }) => {
	const { id, type } = puzzleObj;
	return (
		<TreeItem
			id={`${type}-obj-${id}`}
			onContextMenu={
				onContextMenu &&
				((event) => {
					// The item and its text open the editor; links keep their browser menu.
					if (
						event.target === event.currentTarget ||
						(event.target instanceof Element &&
							event.target.matches('p'))
					) {
						onContextMenu(event, puzzleObj);
					}
				})
			}
		>
			{type === 'puzzle' && (
				<PuzzleListItems puzzleObj={puzzleObj} guildId={guildId} />
			)}
			{type === 'round' && (
				<RoundListItems
					puzzleObj={puzzleObj}
					guildId={guildId}
					onContextMenu={onContextMenu}
				/>
			)}
		</TreeItem>
	);
};

export const MostRecentlyUsed: React.FC<{
	puzzlehunt: IPuzzlehunt;
	guildId: string;
	onContextMenu?: NodeContextMenu;
}> = ({ puzzlehunt, guildId, onContextMenu }) => {
	const sortedPuzzles = Array.from(puzzlehunt.puzzles)
		.filter((puzzle) => puzzle.status !== undefined)
		.sort((a, b) => b.lastStatusUpdate - a.lastStatusUpdate);
	return (
		<>
			{sortedPuzzles.map((puzzle) => (
				<PuzzleTree
					key={puzzle.id}
					puzzleObj={puzzle}
					guildId={guildId}
					onContextMenu={onContextMenu}
				/>
			))}
		</>
	);
};
