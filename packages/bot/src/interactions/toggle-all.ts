import { inHunt, type Registration } from '../interaction-registrations.js';

export const toggleAll: Registration = {
	kind: 'button',
	name: 'toggleAll',
	argCount: 0,
	run: inHunt(async ({ allPuzzlesRoleId }, interaction) => {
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
	}),
};
