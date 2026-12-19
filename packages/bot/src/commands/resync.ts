import { ChannelType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import type { Command } from './types.js';
import type { BelleBotClient } from '../client.js';
import { botLog } from '../bot-log.js';
import { HuntContextError } from '../puzzlehunt-context.js';
import { ResyncError } from '../sync/sync.js';

export const resync: Command = {
	data: new SlashCommandBuilder()
		.setName('resync')
		.setDescription(
			'Refresh existing Discord channels for the active hunt.'
		)
		.addChannelOption((option) =>
			option
				.setName('channel')
				.setDescription(
					'Select a puzzle channel, or a round by its category or index channel.'
				)
				.addChannelTypes(
					ChannelType.GuildText,
					ChannelType.GuildCategory
				)
		),
	async execute(context, interaction) {
		if (!interaction.deferred) {
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		}
		if (context.adminChannelId !== interaction.channelId) {
			await interaction.editReply('Run /resync from the admin channel.');
			return;
		}
		// Use the supplied ID, not the resolved channel: a deleted/unavailable
		// selection must never be interpreted as "all channels".
		const option = interaction.options.get('channel');
		const channelId = option ? String(option.value) : undefined;
		const target = option
			? `the puzzle or round for <#${channelId}>`
			: 'all associated channels in the active hunt';
		await interaction.editReply(`Resyncing ${target}…`);
		try {
			const backend = (
				interaction.client as BelleBotClient
			).getPostgresHuntForGuild(interaction.guildId);
			if (!backend) {
				throw new ResyncError('Resync is disabled for this guild.');
			}
			await backend.worker.resync(
				context.address,
				interaction.guild,
				channelId
			);
		} catch (cause) {
			if (!(cause instanceof ResyncError) || cause.cause) {
				botLog('error', 'discord.resync_failed', {}, cause);
			}
			throw new HuntContextError(
				409,
				cause instanceof ResyncError
					? cause.message
					: 'Resync failed. Inspect the bot logs.',
				{ cause }
			);
		}
		await interaction.editReply(`Resynced ${target}.`);
	},
};
