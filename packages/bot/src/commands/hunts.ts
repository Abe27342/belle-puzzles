import {
	escapeMarkdown,
	SlashCommandBuilder,
	type ChatInputCommandInteraction,
	type SlashCommandStringOption,
} from 'discord.js';
import {
	HuntCommandError,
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

function formatHuntName(name: string) {
	const singleLineName = name.replace(/\s+/g, ' ').trim();
	return escapeMarkdown(
		singleLineName.length > 70
			? `${singleLineName.slice(0, 67)}...`
			: singleLineName
	);
}

function formatHuntListPage(hunts: HuntListing['hunts'], page: number) {
	if (!hunts.length) {
		return 'No hunts are associated with this server.';
	}
	const huntsPerPage = 8;
	const pageCount = Math.ceil(hunts.length / huntsPerPage);
	if (page > pageCount) {
		return `There are only ${pageCount} page(s). Use /hunts list with a page from 1 to ${pageCount}.`;
	}
	const firstIndex = (page - 1) * huntsPerPage;
	return [
		`Hunts for this server (page ${page}/${pageCount}):`,
		...hunts
			.slice(firstIndex, firstIndex + huntsPerPage)
			.map(
				(hunt) =>
					`${hunt.active ? '**Active**: ' : ''}${formatHuntName(
						hunt.name
					)}  \`${hunt.huntId}\``
			),
	].join('\n');
}

async function loadGuildHuntListing(interaction: ChatInputCommandInteraction) {
	const { guild } = interaction;
	if (!guild) {
		throw new HuntContextError(
			403,
			'Run /hunts in the server admin channel.'
		);
	}
	const backend = getHuntAdminBackend(
		interaction.client as BelleBotClient,
		guild,
		interaction.channelId
	);
	const listing = await backend.documents.list(guild.id);
	if (listing.guildId !== guild.id) {
		throw new HuntContextError(
			409,
			'The hunt listing belongs to another server.'
		);
	}
	return { backend, listing };
}

const huntNotFoundMessage =
	'No hunt with that ID in this server. Copy the ID from /hunts list.';

async function findRequestedHunt(interaction: ChatInputCommandInteraction) {
	const { backend, listing } = await loadGuildHuntListing(interaction);
	const requestedId = interaction.options.getString('hunt_id', true);
	const hunt = listing.hunts.find(({ huntId }) => huntId === requestedId);
	if (!hunt) {
		return;
	}
	const scope = { guildId: listing.guildId, huntId: hunt.huntId };
	const label = `${formatHuntName(hunt.name)} (\`${hunt.huntId}\`)`;
	return { backend, scope, label, active: hunt.active };
}

async function listHunts(interaction: ChatInputCommandInteraction) {
	const { listing } = await loadGuildHuntListing(interaction);
	await interaction.editReply(
		formatHuntListPage(
			listing.hunts,
			interaction.options.getInteger('page') ?? 1
		)
	);
}

function createHuntFromAdminChannel(interaction: ChatInputCommandInteraction) {
	return createHunt(interaction, interaction.channelId);
}

async function setActiveHunt(interaction: ChatInputCommandInteraction) {
	const target = await findRequestedHunt(interaction);
	if (!target) {
		await interaction.editReply(huntNotFoundMessage);
		return;
	}
	const { backend, scope, label } = target;
	const provider = (interaction.client as BelleBotClient).puzzlehuntProvider;
	const selected = await backend.documents.selectActive(scope).finally(() => {
		// Even a lost reply may have changed the selection.
		provider.invalidateActive(scope.guildId);
	});
	if (
		selected.guildId !== scope.guildId ||
		selected.huntId !== scope.huntId
	) {
		throw new HuntContextError(
			409,
			'Could not confirm the active selection. Check /hunts list.'
		);
	}
	await interaction.editReply(`Active hunt: ${label}.`);
}

async function deleteHunt(interaction: ChatInputCommandInteraction) {
	const target = await findRequestedHunt(interaction);
	if (!target) {
		await interaction.editReply(huntNotFoundMessage);
		return;
	}
	const { backend, scope, label, active } = target;
	if (active) {
		await interaction.editReply(
			'Cannot delete the active hunt. Select a different hunt with /hunts set_active first.'
		);
		return;
	}
	if (interaction.options.getBoolean('confirm') !== true) {
		await interaction.editReply(
			`Nothing deleted. To permanently delete ${label} and its PostgreSQL history, run \`/hunts delete hunt_id:${scope.huntId} confirm:True\`. Discord channels, roles, and Google Drive files will be kept.`
		);
		return;
	}
	try {
		await backend.worker.deleteHunt(scope);
	} catch (error) {
		if (!(error instanceof HuntCommandError)) {
			throw error;
		}
		throw new HuntContextError(409, error.message, { cause: error });
	}
	await interaction.editReply(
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
				return createHuntFromAdminChannel(interaction);
			case 'set_active':
				return setActiveHunt(interaction);
			case 'delete':
				return deleteHunt(interaction);
			default:
				throw new HuntContextError(400, 'Unknown /hunts subcommand.');
		}
	},
};
