import { isButton, queuedControl } from '../interaction-dispatch.js';

export const toggleRound = queuedControl(isButton, {
	name: 'toggleRound',
	async execute({ puzzlehunt }, interaction) {
		const member = await interaction.guild.members.fetch(
			interaction.user.id
		);

		const round = Array.from(puzzlehunt.rounds).find(
			(round) => round.discord.indexChannelId === interaction.channel.id
		);
		const role = round.discord.roleId;

		if (member.roles.cache.has(role)) {
			await member.roles.remove(role);
			await interaction.editReply(
				'Only selected puzzles in this round will now be visible.'
			);
		} else {
			await member.roles.add(role);
			await interaction.editReply(
				'All puzzles in this round are now visible.'
			);
		}
	},
});
