import { isButton, queuedControl } from '../interaction-dispatch.js';

export const toggleAll = queuedControl(isButton, {
	name: 'toggleAll',
	async execute({ allPuzzlesRoleId }, interaction) {
		const member = await interaction.guild.members.fetch(
			interaction.user.id
		);

		if (member.roles.cache.has(allPuzzlesRoleId)) {
			await member.roles.remove(allPuzzlesRoleId);
			await interaction.editReply('Removed the "all channels" role.');
		} else {
			await member.roles.add(allPuzzlesRoleId);
			await interaction.editReply('All channels are now visible.');
		}
	},
});
