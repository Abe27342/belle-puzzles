import {
	CacheType,
	ChatInputCommandInteraction,
	MessageFlags,
	SlashCommandBuilder,
} from 'discord.js';
import type { PuzzlehuntContext } from '../puzzlehunt-context.js';
import { Command } from './types.js';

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

		const matchingPuzzles = Array.from(puzzlehunt.puzzles).filter(
			(puzzle) => puzzle.discord?.channelId === interaction.channelId
		);

		if (matchingPuzzles.length === 0) {
			await interaction.editReply(
				'No puzzle is associated with this channel!'
			);
			return;
		}

		let [puzzle] = matchingPuzzles;
		const answer = interaction.options.getString(ANSWER_ARG);
		puzzlehunt.solve(puzzle.id, answer);
		await puzzlehunt.flush();

		await interaction.editReply(`Puzzle solved with "${answer}".`);
	},
};
