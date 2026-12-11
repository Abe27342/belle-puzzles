import {
	CacheType,
	ChatInputCommandInteraction,
	MessageFlags,
	SlashCommandBuilder,
} from 'discord.js';
import type { PuzzlehuntContext } from '../puzzlehunt-context.js';
import { Command } from './types.js';
import { puzzleForChannel, savePuzzleAnswer } from './puzzle-write.js';

const ANSWER_ARG = 'answer';

export const solve: Command = {
	data: new SlashCommandBuilder()
		.setName('solve')
		.addStringOption((builder) =>
			builder
				.setDescription('Answer to the puzzle')
				.setName(ANSWER_ARG)
				.setRequired(true)
		)
		.setDescription('Marks a puzzle as solved with the provided answer.'),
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

		const answer = interaction.options.getString(ANSWER_ARG);
		await interaction.editReply(
			await savePuzzleAnswer(puzzlehunt, puzzle, answer)
		);
	},
};
