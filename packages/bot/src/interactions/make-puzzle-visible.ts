import { inHunt, type Registration } from '../interaction-registrations.js';

export const makePuzzleVisible: Registration = {
	kind: 'stringSelect',
	name: 'makePuzzleVisible',
	argCount: 0,
	run: inHunt(async ({ puzzlehunt }, interaction) => {
		const member = await interaction.guild.members.fetch(
			interaction.user.id
		);

		const puzzleIds = interaction.values;

		const roles = puzzleIds.map((puzzleId) => {
			const puzzle = puzzlehunt.getPuzzle(puzzleId);
			return interaction.guild.roles.cache.get(puzzle.discord.roleId);
		});

		await member.roles.add(roles);
		await interaction.message.edit('');
		await interaction.editReply(
			`Subscribed to ${interaction.values.length} channel${
				interaction.values.length !== 1 ? 's' : ''
			}.`
		);
	}),
};
