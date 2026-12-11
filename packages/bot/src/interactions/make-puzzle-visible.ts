import { isStringSelect, queuedControl } from '../interaction-dispatch.js';

export const makePuzzleVisible = queuedControl(isStringSelect, {
	name: 'makePuzzleVisible',
	async execute({ puzzlehunt }, interaction) {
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
	},
});
