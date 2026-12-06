import {
	ChannelType,
	type ChatInputCommandInteraction,
	type Guild,
	MessageFlags,
	OverwriteType,
	PermissionsBitField,
	SlashCommandBuilder,
	type SlashCommandStringOption,
} from 'discord.js';
import { Command } from './types.js';
import {
	getHuntAdminBackend,
	HuntContextError,
	getSetupDocuments,
	resolveHuntDescriptor,
} from '../puzzlehunt-context.js';
import type { BelleBotClient } from '../client.js';
import {
	snowflake,
	type HuntScope,
} from '@belle-puzzles/puzzlehunt-model/document';
import { getHuntAdminChannels, PUZZLE_ADMIN_CHANNEL } from '../utils/index.js';

const NAME_ARG = 'name';
const FOLDER_LINK_ARG = 'folder_link';

export const huntNameOption = (option: SlashCommandStringOption) =>
	option
		.setName(NAME_ARG)
		.setDescription('Name of the puzzle hunt')
		.setRequired(true);

export const huntFolderOption = (option: SlashCommandStringOption) =>
	option
		.setName(FOLDER_LINK_ARG)
		.setDescription(
			'Link to the Google Drive folder to place puzzles in. Be sure to make this folder public + editable.'
		)
		.setRequired(true);

async function settleResources<T extends readonly unknown[] | []>(work: T) {
	await Promise.allSettled(work);
	return Promise.all(work);
}

export const create: Command = {
	requiresSerializedContext: false,
	data: new SlashCommandBuilder()
		.setName('create')
		.addStringOption(huntNameOption)
		.addStringOption(huntFolderOption)
		.setDescription(
			'Creates a puzzle hunt in the server it is executed in.'
		),
	execute: (_, interaction) => createHunt(interaction),
};

export async function createHuntInAdminChannel(
	interaction: ChatInputCommandInteraction,
	adminChannelId: string
) {
	if (adminChannelId !== interaction.channelId)
		throw new HuntContextError(403, 'Run /hunts from the admin channel.');
	await createHunt(interaction, adminChannelId);
}

async function createAdminChannel(guild: Guild) {
	const channel = await guild.channels.create({
		name: PUZZLE_ADMIN_CHANNEL,
		type: ChannelType.GuildText,
		permissionOverwrites: [
			{
				id: guild.id,
				deny: [PermissionsBitField.Flags.ViewChannel],
				type: OverwriteType.Role,
			},
			{
				id: guild.client.user,
				allow: [PermissionsBitField.Flags.ViewChannel],
				type: OverwriteType.Member,
			},
		],
	});
	return channel.id;
}

/** Creation selects the new hunt before provisioning; leave partial setups for inspection. */
async function createHunt(
	interaction: ChatInputCommandInteraction,
	existingAdminChannelId?: string
) {
	if (interaction.deferred) {
		await interaction.editReply('Creating puzzle hunt...');
	} else {
		await interaction.reply({
			content: 'Creating puzzle hunt...',
			flags: MessageFlags.Ephemeral,
		});
	}
	const { guild } = interaction;
	const client = interaction.client as BelleBotClient;
	const match = interaction.options
		.getString(FOLDER_LINK_ARG, true)
		.match(
			/https\:\/\/drive\.google\.com\/drive\/folders\/(.*?)\?usp=(sharing|share_link)/
		);
	if (!match || !match[1].trim()) {
		await interaction.editReply(
			'Invalid Google Drive folder link. Please use the link obtained from using "get link" on the folder UI.'
		);
		return;
	}
	const [, googleFolderId] = match;
	const name = interaction.options.getString(NAME_ARG, true);
	if (!name.trim()) {
		await interaction.editReply('A puzzle hunt name is required.');
		return;
	}
	const documents =
		existingAdminChannelId === undefined
			? getSetupDocuments(client, guild)
			: getHuntAdminBackend(client, guild, existingAdminChannelId)
					.documents;
	let scope: HuntScope;
	try {
		scope = await documents.create(guild.id, { name });
	} catch (error) {
		throw new HuntContextError(
			503,
			'Could not confirm PostgreSQL hunt creation. No Discord resources were created; check the active hunt before retrying.',
			{ cause: error }
		);
	}
	if (scope.guildId !== guild.id) {
		throw new HuntContextError(
			409,
			'The created hunt belongs to another guild.'
		);
	}

	const [adminChannelId, indexChannel, logCategory, allPuzzlesRole] =
		await settleResources([
			existingAdminChannelId ?? createAdminChannel(guild),
			guild.channels.create({
				type: ChannelType.GuildCategory,
				name: 'Puzzle Index',
			}),
			guild.channels.create({
				type: ChannelType.GuildCategory,
				name: 'Logs',
			}),
			guild.roles.create({
				name: 'All Puzzles',
				mentionable: false,
			}),
		]);

	const [addSolveChannel, updateChannel] = await settleResources([
		guild.channels.create({
			name: 'puzzle-add-solves',
			permissionOverwrites: [
				{
					id: interaction.guild.id,
					deny: [PermissionsBitField.Flags.SendMessages],
					type: OverwriteType.Role,
				},
				{
					id: interaction.client.user,
					allow: [PermissionsBitField.Flags.SendMessages],
					type: OverwriteType.Member,
				},
			],
			parent: logCategory,
		}),
		guild.channels.create({
			name: 'puzzle-updates',
			permissionOverwrites: [
				{
					id: interaction.guild.id,
					deny: [PermissionsBitField.Flags.SendMessages],
					type: OverwriteType.Role,
				},
				{
					id: interaction.client.user,
					allow: [PermissionsBitField.Flags.SendMessages],
					type: OverwriteType.Member,
				},
			],
			parent: logCategory,
		}),
	]);

	await documents.submit(scope, {
		commandId: crypto.randomUUID(),
		command: {
			type: 'update-configuration',
			configuration: {
				googleFolderId,
				indexId: snowflake(indexChannel.id),
				allPuzzlesRoleId: snowflake(allPuzzlesRole.id),
				loggingChannelIds: {
					puzzleAdd: snowflake(addSolveChannel.id),
					puzzleSolve: snowflake(addSolveChannel.id),
					puzzleStatusUpdate: snowflake(updateChannel.id),
				},
			},
		},
	});
	const active = await resolveHuntDescriptor(client, guild);
	if (active?.huntId !== scope.huntId) {
		throw new HuntContextError(
			409,
			'Active selection changed during creation; inspect the setup before proceeding.'
		);
	}
	const channels = getHuntAdminChannels(guild);
	if (
		channels.size !== 1 ||
		channels.get(adminChannelId)?.type !== ChannelType.GuildText
	) {
		throw new HuntContextError(
			409,
			'Admin channel changed during creation; inspect the Discord setup before proceeding.'
		);
	}

	await interaction.editReply('Puzzle hunt created!');
}
