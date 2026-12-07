import {
	escapeMarkdown,
	MessageFlags,
	SlashCommandBuilder,
	type ChatInputCommandInteraction,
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
import { createHunt, huntFolderOption, huntNameOption } from './create.js';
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

async function adminBackend(interaction: ChatInputCommandInteraction) {
	if (!interaction.deferred)
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
	return getHuntAdminBackend(
		interaction.client as BelleBotClient,
		interaction.guild,
		interaction.channelId
	);
}

function reply(interaction: ChatInputCommandInteraction, content: string) {
	return interaction.editReply({ content, allowedMentions: { parse: [] } });
}

async function getHuntCollection(interaction: ChatInputCommandInteraction) {
	const backend = await adminBackend(interaction);
	const listing = await backend.documents.list(interaction.guild.id);
	if (listing.guildId !== interaction.guild.id)
		throw new HuntContextError(
			409,
			'The hunt listing belongs to another server.'
		);
	return { backend, hunts: listing.hunts };
}

async function getTargetHunt(interaction: ChatInputCommandInteraction) {
	const { backend, hunts } = await getHuntCollection(interaction);
	const huntId = interaction.options.getString('hunt_id', true);
	const target = hunts.find((hunt) => hunt.huntId === huntId);
	if (!isUuid(huntId) || !target) {
		await reply(
			interaction,
			'No hunt with that ID in this server. Copy the ID from /hunts list.'
		);
		return;
	}
	const scope = { guildId: snowflake(interaction.guild.id), huntId };
	const label = `${displayName(target.name)} (\`${huntId}\`)`;
	return { backend, scope, label, active: target.active };
}

async function listHunts(interaction: ChatInputCommandInteraction) {
	const { hunts } = await getHuntCollection(interaction);
	await reply(
		interaction,
		listPage(hunts, interaction.options.getInteger('page') ?? 1)
	);
}

async function createServerHunt(interaction: ChatInputCommandInteraction) {
	await adminBackend(interaction);
	await createHunt(interaction, interaction.channelId);
}

async function setActiveHunt(interaction: ChatInputCommandInteraction) {
	const target = await getTargetHunt(interaction);
	if (!target) return;
	const { backend, scope, label } = target;
	const selected = await backend.documents.selectActive(scope);
	if (selected.guildId !== scope.guildId || selected.huntId !== scope.huntId)
		throw new HuntContextError(
			409,
			'Could not confirm the active selection. Check /hunts list.'
		);
	await reply(interaction, `Active hunt: ${label}.`);
}

async function deleteHunt(interaction: ChatInputCommandInteraction) {
	const target = await getTargetHunt(interaction);
	if (!target) return;
	const { backend, scope, label, active } = target;
	if (active) {
		await reply(
			interaction,
			'Cannot delete the active hunt. Select a different hunt with /hunts set_active first.'
		);
		return;
	}
	if (interaction.options.getBoolean('confirm') !== true) {
		await reply(
			interaction,
			`Nothing deleted. To permanently delete ${label} and its PostgreSQL history, run \`/hunts delete hunt_id:${scope.huntId} confirm:True\`. Discord channels, roles, and Google Drive files will be kept.`
		);
		return;
	}
	try {
		await backend.worker.deleteHunt(scope);
	} catch (error) {
		if (!(error instanceof HuntCommandError)) throw error;
		throw new HuntContextError(409, error.message, { cause: error });
	}
	await reply(
		interaction,
		`Deleted ${label} from PostgreSQL. Discord channels, roles, and Google Drive files were kept.`
	);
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
					"Permanently delete an inactive hunt from belle's database only."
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
		switch (interaction.options.getSubcommand()) {
			case 'list':
				return listHunts(interaction);
			case 'create':
				return createServerHunt(interaction);
			case 'set_active':
				return setActiveHunt(interaction);
			case 'delete':
				return deleteHunt(interaction);
			default:
				throw new HuntContextError(400, 'Unknown /hunts subcommand.');
		}
	},
};
