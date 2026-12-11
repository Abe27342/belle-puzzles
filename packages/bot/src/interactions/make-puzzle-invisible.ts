import { inHunt, type Registration } from '../interaction-registrations.js';
import { getAncestorRounds } from '../utils/index.js';

export const makePuzzleInvisible: Registration = {
	kind: 'stringSelect',
	name: 'makePuzzleInvisible',
	argCount: 0,
	run: inHunt(async ({ puzzlehunt }, interaction) => {
		if (interaction.values.length === 0) {
			await interaction.message.edit('');
			await interaction.editReply('No channels selected.');
			return;
		}

		const member = await interaction.guild.members.fetch(
			interaction.user.id
		);

		const puzzleIds = interaction.values;

		const roles = puzzleIds.map((puzzleId) => {
			const puzzle = puzzlehunt.getPuzzle(puzzleId);
			return interaction.guild.roles.cache.get(puzzle.discord.roleId);
		});

		// In addition to removing role for the puzzle, also remove "all puzzles in a round" role for all ancestors
		// Rationale: intent is to hide these puzzles. Just removing the role won't do it. User can always add back
		// just the ones they cared about if they want.
		const parent = puzzlehunt.getRound(
			puzzlehunt.getPuzzle(puzzleIds[0]).parentId
		);

		await member.roles.remove([
			...roles,
			...getAncestorRounds(puzzlehunt, parent)
				.map((round) => round.discord.roleId)
				.filter((roleId) => member.roles.cache.has(roleId)),
		]);
		await interaction.message.edit('');
		await interaction.editReply(
			`Unsubscribed from ${interaction.values.length} channel${
				interaction.values.length !== 1 ? 's' : ''
			}.`
		);
	}),
};
