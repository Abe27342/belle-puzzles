import {
	CacheType,
	ChatInputCommandInteraction,
	MessageFlags,
	SlashCommandBuilder,
} from 'discord.js';
import type { PuzzlehuntContext } from '../puzzlehunt-context.js';
import { Command } from './types.js';
import { puzzleForChannel, savePuzzleStatus } from './puzzle-write.js';

const STATUS_ARG = 'status';

export const updateStatus: Command = {
	data: new SlashCommandBuilder()
		.setName('update_status')
		.addStringOption((builder) =>
			builder
				.setDescription(
					'Current status for this puzzle. Leave empty to clear status. Status will be auto-cleared on solve.'
				)
				.setName(STATUS_ARG)
		)
		.setDescription("Updates a puzzle's status."),
	async execute(
		context: PuzzlehuntContext,
		interaction: ChatInputCommandInteraction<CacheType>
	) {
		const { puzzlehunt } = context;
		if (!interaction.deferred) {
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		}

		const puzzle = puzzleForChannel(puzzlehunt, interaction.channelId);
		if (!puzzle) {
			await interaction.editReply(
				'No puzzle is associated with this channel!'
			);
			return;
		}

		const status = interaction.options.getString(STATUS_ARG);
		await interaction.editReply(
			await savePuzzleStatus(puzzlehunt, puzzle, status)
		);
	},
};
