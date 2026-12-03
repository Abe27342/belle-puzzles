import {
	CacheType,
	ChatInputCommandInteraction,
	MessageFlags,
	SlashCommandBuilder,
} from 'discord.js';
import { PuzzlehuntContext } from '../puzzlehunt-context.js';
import { Command } from './types.js';

export const unsolve: Command = {
	data: new SlashCommandBuilder()
		.setName('unsolve')
		.setDescription(
			'Un-solves a puzzle that was erroneously marked solved.'
		),
	async execute(
		{ puzzlehunt }: PuzzlehuntContext,
		interaction: ChatInputCommandInteraction<CacheType>
	) {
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
		puzzlehunt.solve(puzzle.id, undefined);

		await puzzlehunt.flush();
		await interaction.editReply('Success!');
	},
};
