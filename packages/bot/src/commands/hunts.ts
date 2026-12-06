import {
	escapeMarkdown,
	MessageFlags,
	SlashCommandBuilder,
	type SlashCommandStringOption,
} from 'discord.js';
import {
	HuntCommandError,
	isUuid,
	snowflake,
	type HuntListing,
} from '@belle-puzzles/puzzlehunt-model/document';
import type { BelleBotClient } from '../client.js';
import {
	getHuntAdminBackend,
	HuntContextError,
} from '../puzzlehunt-context.js';
import {
	createHuntInAdminChannel,
	huntFolderOption,
	huntNameOption,
} from './create.js';
import type { Command } from './types.js';

const huntIdOption = (option: SlashCommandStringOption) =>
	option
		.setName('hunt_id')
		.setDescription('Hunt ID from /hunts list')
		.setRequired(true);

// Hunt names come from the document service, not just Discord slash options.
function displayName(name: string) {
	const line = name.replace(/\s+/g, ' ').trim();
	return escapeMarkdown(line.length > 70 ? `${line.slice(0, 67)}...` : line);
}

function listPage(hunts: HuntListing['hunts'], page: number) {
	if (!hunts.length) return 'No hunts are associated with this server.';
	const size = 8;
	const pages = Math.ceil(hunts.length / size);
	if (page > pages)
		return `There are only ${pages} page(s). Use /hunts list with a page from 1 to ${pages}.`;
	return [
		`Hunts for this server (page ${page}/${pages}):`,
		...hunts
			.slice((page - 1) * size, page * size)
			.map(
				(hunt) =>
					`${hunt.active ? '**Active**: ' : ''}${displayName(
						hunt.name
					)}  \`${hunt.huntId}\``
			),
	].join('\n');
}

export const hunts: Command = {
	requiresSerializedContext: false,
	data: new SlashCommandBuilder()
		.setName('hunts')
		.setDescription(
			"Manage this server's hunts from the Belle admin channel."
		)
		.addSubcommand((sub) =>
			sub
				.setName('list')
				.setDescription("List this server's hunts and their IDs.")
				.addIntegerOption((option) =>
					option
						.setName('page')
						.setDescription('Results page')
						.setMinValue(1)
				)
		)
		.addSubcommand((sub) =>
			sub
				.setName('create')
				.setDescription(
					'Create and activate a hunt using this admin channel.'
				)
				.addStringOption(huntNameOption)
				.addStringOption(huntFolderOption)
		)
		.addSubcommand((sub) =>
			sub
				.setName('set_active')
				.setDescription('Switch the active hunt for this server.')
				.addStringOption(huntIdOption)
		)
		.addSubcommand((sub) =>
			sub
				.setName('delete')
				.setDescription(
					'Permanently delete an inactive hunt from PostgreSQL only.'
				)
				.addStringOption(huntIdOption)
				.addBooleanOption((option) =>
					option
						.setName('confirm')
						.setDescription(
							'Confirm permanent deletion. Discord and Google Drive are left alone.'
						)
				)
		),
	async execute(_, interaction) {
		if (!interaction.deferred)
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const { guild, channelId, options } = interaction;
		const backend = getHuntAdminBackend(
			interaction.client as BelleBotClient,
			guild,
			channelId
		);
		const action = options.getSubcommand();
		if (action === 'create') {
			await createHuntInAdminChannel(interaction, channelId);
			return;
		}
		const reply = (content: string) =>
			interaction.editReply({ content, allowedMentions: { parse: [] } });
		const listing = await backend.documents.list(guild.id);
		if (listing.guildId !== guild.id)
			throw new HuntContextError(
				409,
				'The hunt listing belongs to another server.'
			);
		if (action === 'list') {
			await reply(
				listPage(listing.hunts, options.getInteger('page') ?? 1)
			);
			return;
		}
		const huntId = options.getString('hunt_id', true);
		const target = listing.hunts.find((hunt) => hunt.huntId === huntId);
		if (!isUuid(huntId) || !target) {
			await reply(
				'No hunt with that ID in this server. Copy the ID from /hunts list.'
			);
			return;
		}
		const scope = { guildId: snowflake(guild.id), huntId };
		const label = `${displayName(target.name)} (\`${huntId}\`)`;
		if (action === 'set_active') {
			const selected = await backend.documents.selectActive(scope);
			if (selected.guildId !== guild.id || selected.huntId !== huntId)
				throw new HuntContextError(
					409,
					'Could not confirm the active selection. Check /hunts list.'
				);
			await reply(`Active hunt: ${label}.`);
			return;
		}
		if (action !== 'delete')
			throw new HuntContextError(400, 'Unknown /hunts subcommand.');
		if (target.active) {
			await reply(
				'Cannot delete the active hunt. Select a different hunt with /hunts set_active first.'
			);
			return;
		}
		if (options.getBoolean('confirm') !== true) {
			await reply(
				`Nothing deleted. To permanently delete ${label} and its PostgreSQL history, run \`/hunts delete hunt_id:${huntId} confirm:True\`. Discord channels, roles, and Google Drive files will be kept.`
			);
			return;
		}
		try {
			await backend.worker.deleteInactive(scope);
		} catch (error) {
			if (!(error instanceof HuntCommandError)) throw error;
			throw new HuntContextError(409, error.message, { cause: error });
		}
		await reply(
			`Deleted ${label} from PostgreSQL. Discord channels, roles, and Google Drive files were kept.`
		);
	},
};
