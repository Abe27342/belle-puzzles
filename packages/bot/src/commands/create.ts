import {
	CacheType,
	ChannelType,
	ChatInputCommandInteraction,
	MessageFlags,
	OverwriteType,
	PermissionsBitField,
	SlashCommandBuilder,
} from 'discord.js';
import { Command } from './types.js';
import {
	type PuzzlehuntContext,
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

async function settleResources<T extends readonly unknown[] | []>(work: T) {
	await Promise.allSettled(work);
	return Promise.all(work);
}

/**
 * Creates a PostgreSQL hunt and provisions its Discord resources.
 *
 * @remarks
 * With no admin channel, create selects a new hunt and leaves earlier hunts
 * intact. PostgreSQL creation precedes Discord resource provisioning. The
 * complete folder/index/all-role/log-channel configuration is saved with one
 * document command and acknowledged before reporting success. Failed creates
 * leave their resources for inspection rather than attempting unsafe retries.
 */
export const create: Command = {
	requiresSerializedContext: false,
	data: new SlashCommandBuilder()
		.setName('create')
		.addStringOption((builder) =>
			builder
				.setDescription('Name of the puzzle hunt')
				.setName(NAME_ARG)
				.setRequired(true)
		)
		.addStringOption((builder) =>
			builder
				.setDescription(
					'Link to the Google Drive folder to place puzzles in. Be sure to make this folder public + editable.'
				)
				.setName(FOLDER_LINK_ARG)
				.setRequired(true)
		)
		.setDescription(
			'Creates a puzzle hunt in the server it is executed in.'
		),
	async execute(
		_: PuzzlehuntContext,
		interaction: ChatInputCommandInteraction<CacheType>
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
			.getString(FOLDER_LINK_ARG)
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
		const documents = getSetupDocuments(client, guild);
		let scope: HuntScope;
		try {
			scope = await documents.create(guild.id, {
				name: interaction.options.getString(NAME_ARG),
			});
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

		const [adminChannel, indexChannel, logCategory, allPuzzlesRole] =
			await settleResources([
				guild.channels.create({
					name: PUZZLE_ADMIN_CHANNEL,
					type: ChannelType.GuildText,
					permissionOverwrites: [
						{
							id: interaction.guild.id,
							deny: [PermissionsBitField.Flags.ViewChannel],
							type: OverwriteType.Role,
						},
						{
							id: interaction.client.user,
							allow: [PermissionsBitField.Flags.ViewChannel],
							type: OverwriteType.Member,
						},
					],
				}),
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
		if (channels.size !== 1 || !channels.has(adminChannel.id)) {
			throw new HuntContextError(
				409,
				'Admin channel changed during creation; inspect the Discord setup before proceeding.'
			);
		}

		await interaction.editReply('Puzzle hunt created!');
	},
};
