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
} from '../puzzlehunt-context.js';
import type { BelleBotClient } from '../client.js';
import { snowflake } from '@belle-puzzles/puzzlehunt-model/document';
import {
	parsePuzzlehuntPin,
	type PostgresHuntPin,
} from '@belle-puzzles/puzzlehunt-model/http';
import { getHuntContextMessage } from '../utils/index.js';

const PUZZLE_ADMIN_CHANNEL = 'belle-bot-admin';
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
 * PostgreSQL collection creation precedes hunt-level resource provisioning. The
 * complete folder/index/all-role/log-channel configuration is saved with one
 * document command and acknowledged before the backend pin and success
 * reply. A changed active selection before pin publication is an incomplete create.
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
		const postgres = client.getPostgresHuntForGuild(guild.id);
		if (!client.isGuildAllowed(guild.id)) {
			throw new HuntContextError(
				403,
				'PostgreSQL is not authorized for this guild.'
			);
		}
		const metadataChannels = guild.channels.cache.filter(
			(value) => value.name === PUZZLE_ADMIN_CHANNEL
		);
		if (metadataChannels.size !== 0) {
			const pin = await getHuntContextMessage(guild);
			if (
				pin &&
				'backend' in parsePuzzlehuntPin(JSON.parse(pin.content))
			) {
				throw new HuntContextError(
					postgres ? 409 : 403,
					postgres
						? 'An existing PostgreSQL hunt or partial setup was found. Inspect it; do not rerun /create.'
						: 'PostgreSQL is disabled for this existing backend pin. It cannot be replaced with a Fluid hunt.'
				);
			}
			await interaction.editReply(
				'Existing puzzle hunt was found on this server.\n' +
					(pin
						? 'The existing Fluid pin will not be replaced.'
						: 'Inspect the existing pin and database; deleting the channel is not a PostgreSQL reset or resume.')
			);
			return;
		}
		if (!postgres) {
			throw new HuntContextError(
				503,
				'A PostgreSQL backend is required to create a puzzle hunt. Configure it before running /create.'
			);
		}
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
		const scope = await postgres.documents.create(guild.id, {
			name: interaction.options.getString(NAME_ARG),
		});

		const [adminChannel, indexChannel, logCategory, allPuzzlesRole] =
			await settleResources([
				guild.channels.create({
					name: PUZZLE_ADMIN_CHANNEL,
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

		await postgres.documents.submit(scope, {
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
		const active = await postgres.documents.readActive(guild.id);
		if (active.huntId !== scope.huntId) {
			throw new Error(
				'Active selection changed during creation; inspect before publishing a pin.'
			);
		}
		const marker: PostgresHuntPin = {
			version: 1,
			backend: 'postgres',
			guildId: guild.id,
		};
		const message = await adminChannel.send(JSON.stringify(marker));
		await message.pin();

		await interaction.editReply('Puzzle hunt created!');
	},
};
