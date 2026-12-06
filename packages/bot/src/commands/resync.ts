import {
	ChannelType,
	MessageFlags,
	PermissionFlagsBits,
	SlashCommandBuilder,
} from 'discord.js';
import type { Command } from './types.js';
import type { BelleBotClient } from '../client.js';
import { HuntContextError } from '../puzzlehunt-context.js';
import { resyncHunt, ResyncError } from '../sync/sync.js';

// Standalone Fluid bots don't have the PostgreSQL worker's serialization.
const resyncingFluidGuilds = new Set<string>();

export const resync: Command = {
	adminOnly: true,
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
		if (!interaction.deferred)
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		if (
			!interaction.memberPermissions?.has(
				PermissionFlagsBits.Administrator
			)
		) {
			await interaction.editReply('Only administrators can run /resync.');
			return;
		}
		if (context.huntContextMessage.channelId !== interaction.channelId) {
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
			if (context.address.backend === 'postgres') {
				const backend = (
					interaction.client as BelleBotClient
				).getPostgresHuntForGuild(interaction.guildId);
				if (!backend)
					throw new ResyncError('Resync is disabled for this guild.');
				await backend.worker.resync(
					context.address,
					interaction.guild,
					channelId
				);
			} else {
				if (resyncingFluidGuilds.has(interaction.guildId))
					throw new ResyncError(
						'A resync is already running in this guild.'
					);
				resyncingFluidGuilds.add(interaction.guildId);
				try {
					await resyncHunt(context, interaction.guild, channelId);
				} finally {
					resyncingFluidGuilds.delete(interaction.guildId);
				}
			}
		} catch (cause) {
			if (!(cause instanceof ResyncError) || cause.cause)
				console.error('Discord resync failed.', cause);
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
