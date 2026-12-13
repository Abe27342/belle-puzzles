import {
	CacheType,
	ChannelType,
	ChatInputCommandInteraction,
	MessageFlags,
	SlashCommandBuilder,
} from 'discord.js';
import type { HuntListing } from '@belle-puzzles/puzzlehunt-model/document';
import { Command } from './types.js';
import {
	type PuzzlehuntContext,
	HuntContextError,
	getSetupDocuments,
} from '../puzzlehunt-context.js';
import { BELLE_USER_ID } from '../utils/index.js';
import type { BelleBotClient } from '../client.js';

export const resetServer: Command = {
	requiresSerializedContext: false,
	testServerOnly: true,
	data: new SlashCommandBuilder()
		.setName('reset_server')
		.setDescription(
			'Debug utility to reset a server to only having a general channel.'
		),
	async execute(
		_: PuzzlehuntContext,
		interaction: ChatInputCommandInteraction<CacheType>
	) {
		const client = interaction.client as BelleBotClient;
		const documents = getSetupDocuments(client, interaction.guild);
		// Even an inactive hunt may still own resources this command would delete.
		let listing: HuntListing;
		try {
			listing = await documents.list(interaction.guildId);
		} catch (error) {
			throw new HuntContextError(
				503,
				'Could not verify that the puzzlehunt database is empty for this guild. No changes were made.',
				{ cause: error }
			);
		}
		if (listing.guildId !== interaction.guildId || listing.hunts.length) {
			throw new HuntContextError(
				409,
				'/reset_server requires a confirmed empty guild. It cannot delete resources in a guild with PostgreSQL hunts.'
			);
		}
		if (interaction.channel.name !== 'general') {
			const content = 'Please run this command from the general channel.';
			if (interaction.deferred) {
				await interaction.editReply(content);
			} else {
				await interaction.reply({
					content,
					flags: MessageFlags.Ephemeral,
				});
			}
			return;
		}
		if (!interaction.deferred) {
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		}
		await interaction.editReply('Deleting channels...');
		await Promise.all(
			interaction.guild.channels.cache
				.filter(
					(channel) =>
						[
							ChannelType.GuildCategory,
							ChannelType.GuildText,
						].includes(channel.type) && channel.name !== 'general'
				)
				.map((channel) => channel.delete())
		);

		await interaction.editReply('Deleting roles...');

		await Promise.all(
			interaction.guild.roles.cache
				.filter(
					(role) =>
						role.editable &&
						role.client.user.id === BELLE_USER_ID &&
						role.name !== '@everyone'
				)
				.map((role) => role.delete())
		);
		await interaction.editReply('Success!');
	},
};
