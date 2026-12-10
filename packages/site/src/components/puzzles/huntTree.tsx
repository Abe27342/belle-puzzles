import * as React from 'react';
import type { IPuzzlehunt, Puzzle, Round } from '@belle-puzzles/puzzlehunt-model';
import { Anchor, TreeItem } from '../../fast';
import { useHuntSession } from './huntSession';
import TimeAgo from './timeAgo';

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
}> = ({ puzzleObj, guildId }) => {
	return (
		<>
			<PuzzleObjCommonListItems puzzleObj={puzzleObj} guildId={guildId} />
			{puzzleObj.children.map((child) => (
				<PuzzleTree
					puzzleObj={child}
					key={child.id}
					guildId={guildId}
				/>
			))}
		</>
	);
};

export const PuzzleTree: React.FC<{ puzzleObj: Puzzle | Round; guildId: string }> = ({
	puzzleObj,
	guildId,
}) => {
	const { id, type } = puzzleObj;
	return (
		<TreeItem id={`${type}-obj-${id}`}>
			{type === 'puzzle' && (
				<PuzzleListItems puzzleObj={puzzleObj} guildId={guildId} />
			)}
			{type === 'round' && (
				<RoundListItems puzzleObj={puzzleObj} guildId={guildId} />
			)}
		</TreeItem>
	);
};

export const MostRecentlyUsed: React.FC<{
	puzzlehunt: IPuzzlehunt;
	guildId: string;
}> = ({ puzzlehunt, guildId }) => {
	const sortedPuzzles = Array.from(puzzlehunt.puzzles)
		.filter((puzzle) => puzzle.status !== undefined)
		.sort((a, b) => b.lastStatusUpdate - a.lastStatusUpdate);
	return (
		<>
			{sortedPuzzles.map((puzzle) => {
				const { id, type } = puzzle;
				return (
					<TreeItem id={`${type}-obj-${id}`} key={id}>
						<PuzzleListItems puzzleObj={puzzle} guildId={guildId} />
					</TreeItem>
				);
			})}
		</>
	);
};
