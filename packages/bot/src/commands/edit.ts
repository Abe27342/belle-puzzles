import {
	getPuzzleCapacityError,
	type DocumentNode,
	type IPuzzlehunt,
} from '@belle-puzzles/puzzlehunt-model';
import {
	CacheType,
	ChannelType,
	ChatInputCommandInteraction,
	SlashCommandBuilder,
} from 'discord.js';
import { Command } from './types.js';
import { PuzzlehuntContext } from '../puzzlehunt-context.js';
import {
	computeAssociatedRoundOrPuzzle,
	findRoundByChannelId,
	getAncestorRounds,
	ROUND_ARG,
} from '../utils/index.js';

const NAME_ARG = 'new_name';
const URL_ARG = 'new_url';
const SHEET_ID_ARG = 'new_sheet_id';
const TOP_LEVEL_ARG = 'top_level';

function changeParent(
	puzzlehunt: IPuzzlehunt,
	node: DocumentNode,
	options: ChatInputCommandInteraction['options']
): string | undefined {
	const channel = options.getChannel(ROUND_ARG);
	const topLevel = options.getBoolean(TOP_LEVEL_ARG);
	if ((channel && topLevel !== null) || (!channel && topLevel !== true)) {
		return 'Specify either parent_round or top_level:true, but not both.';
	}

	const parent = channel
		? findRoundByChannelId(channel.id, puzzlehunt)
		: undefined;
	if (channel && !parent) {
		return 'parent_round must be a round category or index channel in the active hunt.';
	}
	if (node.parentId === parent?.id) {
		return parent ? 'Already in that round.' : 'Already at the top level.';
	}

	if (node.type === 'puzzle') {
		if (!parent) {
			return 'Only rounds can move to the top level. Choose a parent_round for this puzzle.';
		}
		const capacityError = getPuzzleCapacityError(parent, 1);
		if (capacityError) {
			return capacityError;
		}
	} else if (
		parent &&
		getAncestorRounds(puzzlehunt, parent).some(
			(ancestor) => ancestor.id === node.id
		)
	) {
		return 'A round cannot move into itself or one of its descendants.';
	}

	puzzlehunt.move(node, parent);
}

export const edit: Command = {
	data: new SlashCommandBuilder()
		.setName('edit')
		.addSubcommand((builder) =>
			builder
				.setName('name')
				.setDescription('Change the name of a puzzle or round')
				.addStringOption((builder) =>
					builder
						.setName(NAME_ARG)
						.setDescription('New name')
						.setMinLength(1)
						.setRequired(true)
				)
		)
		.addSubcommand((builder) =>
			builder
				.setName('url')
				.setDescription('Change the URL of a puzzle or round')
				.addStringOption((builder) =>
					builder
						.setName(URL_ARG)
						.setDescription('New URL')
						.setMinLength(1)
						.setRequired(true)
				)
		)
		.addSubcommand((builder) =>
			builder
				.setName('sheet_id')
				.setDescription(
					'Change the Google Sheet ID associated with a puzzle.'
				)
				.addStringOption((builder) =>
					builder
						.setName(SHEET_ID_ARG)
						.setDescription('New Google Sheet ID')
						.setMinLength(1)
						.setRequired(true)
				)
		)
		.addSubcommand((builder) =>
			builder
				.setName('parent')
				.setDescription(
					'Move this puzzle or round to a different parent'
				)
				.addChannelOption((builder) =>
					builder
						.setName(ROUND_ARG)
						.setDescription(
							"Destination round's category or index channel"
						)
						.addChannelTypes(
							ChannelType.GuildCategory,
							ChannelType.GuildText
						)
				)
				.addBooleanOption((builder) =>
					builder
						.setName(TOP_LEVEL_ARG)
						.setDescription(
							'Move this round to the top level instead'
						)
				)
		)
		.setDescription('Edit features of existing puzzles and rounds.'),
	async execute(
		{ puzzlehunt }: PuzzlehuntContext,
		interaction: ChatInputCommandInteraction<CacheType>
	) {
		if (!interaction.deferred) {
			await interaction.deferReply({ ephemeral: true });
		}

		const puzzleObj = await computeAssociatedRoundOrPuzzle(
			interaction.channel,
			puzzlehunt
		);
		if (!puzzleObj) {
			await interaction.editReply(
				'This command must be run from a puzzle or round channel.'
			);
			return;
		}

		const subcommand = interaction.options.getSubcommand();
		switch (subcommand) {
			case 'name':
				const newName = interaction.options.getString(NAME_ARG);
				puzzlehunt.changeName(puzzleObj, newName);
				break;
			case 'parent': {
				const message = changeParent(
					puzzlehunt,
					puzzleObj,
					interaction.options
				);
				if (message) {
					await interaction.editReply(message);
					return;
				}
				break;
			}
			case 'url':
				const newUrl = interaction.options.getString(URL_ARG);
				try {
					new URL(newUrl);
				} catch (err) {
					await interaction.editReply('Invalid URL.');
					return;
				}
				puzzlehunt.changeUrl(puzzleObj, newUrl);
				break;
			case 'sheet_id':
				if (puzzleObj.type !== 'puzzle') {
					await interaction.editReply(
						'This command can only be run from a puzzle channel.'
					);
					return;
				}
				const newSheetId = interaction.options.getString(SHEET_ID_ARG);
				puzzlehunt.augmentWithGoogleSheet(puzzleObj, newSheetId);
				break;
		}

		await puzzlehunt.flush();
		await interaction.editReply('Updated.');
	},
};
