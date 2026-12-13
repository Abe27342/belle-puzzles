import type { IPuzzlehunt } from '@belle-puzzles/puzzlehunt-model';
import type { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import {
	HuntCommandError,
	snowflake,
	type HuntScope,
} from '@belle-puzzles/puzzlehunt-model/document';
import {
	HuntHttpError,
	parsePuzzlehuntDescriptor,
	type PostgresHuntDescriptor,
} from '@belle-puzzles/puzzlehunt-model/http';
import { ChannelType, type Guild, type Interaction } from 'discord.js';
import type { BelleBotClient } from './client.js';
import { getHuntAdminChannels, PUZZLE_ADMIN_CHANNEL } from './utils/index.js';

export interface PuzzlehuntContext {
	address: HuntScope;
	puzzlehunt: IPuzzlehunt;
	adminChannelId: string;
	name: string;
	googleFolderId: string;
	indexId: string;
	allPuzzlesRoleId: string;
}

/**
 * Represents an error that occurs within the context of processing a hunt command (either discord or via the service API).
 *
 * @remarks
 * The status and message are surfaced to the user (e.g. API caller, or person who submitted a discord command).
 *
 * Messages should therefore be clear and informative to an end user.
 */
export class HuntContextError extends Error {
	constructor(
		public readonly status: number,
		message: string,
		options?: ErrorOptions
	) {
		super(message, options);
	}
}

function guildDocuments(client: BelleBotClient, guild: Guild) {
	if (!client.isGuildAllowed(guild.id)) {
		throw new HuntContextError(403, 'The bot is disabled for this guild.');
	}
	return client.postgresHunt.documents;
}

function uniqueHuntAdminChannel(guild: Guild) {
	const channels = getHuntAdminChannels(guild);
	const admin = channels.first();
	if (channels.size !== 1 || admin?.type !== ChannelType.GuildText) {
		throw new HuntContextError(
			409,
			`Expected exactly one text channel named ${PUZZLE_ADMIN_CHANNEL}. Inspect the Discord setup.`
		);
	}
	return admin;
}

/** Collection commands must also work when there is no usable active document. */
export function getHuntAdminBackend(
	client: BelleBotClient,
	guild: Guild,
	channelId: string
) {
	const backend = client.getPostgresHuntForGuild(guild.id);
	if (!backend) {
		throw new HuntContextError(403, 'The bot is disabled for this guild.');
	}
	if (uniqueHuntAdminChannel(guild).id !== channelId) {
		throw new HuntContextError(403, 'Run /hunts from the admin channel.');
	}
	return backend;
}

/** Both create and reset preserve any existing or partial Discord setup. */
export function getSetupDocuments(client: BelleBotClient, guild: Guild) {
	const documents = guildDocuments(client, guild);
	if (getHuntAdminChannels(guild).size) {
		throw new HuntContextError(
			409,
			'An existing PostgreSQL hunt or partial setup was found. Inspect the admin channel before changing this setup.'
		);
	}
	return documents;
}

async function activeModel(
	client: BelleBotClient,
	guild: Guild
): Promise<PuzzlehuntModel | undefined> {
	if (!client.isGuildAllowed(guild.id)) {
		throw new HuntContextError(403, 'The bot is disabled for this guild.');
	}
	try {
		return await client.puzzlehuntProvider.getActivePuzzlehunt(guild.id);
	} catch (error) {
		if (
			(error instanceof HuntCommandError && error.code === 'not-found') ||
			(error instanceof HuntHttpError && error.status === 404)
		) {
			return undefined;
		}
		if (error instanceof HuntCommandError && error.code === 'conflict') {
			throw new HuntContextError(409, error.message, { cause: error });
		}
		throw new HuntContextError(
			503,
			'The puzzlehunt service could not resolve the active hunt.',
			{ cause: error }
		);
	}
}

function descriptorOf(model: PuzzlehuntModel): PostgresHuntDescriptor {
	const snapshot = model.committedSnapshot;
	try {
		return parsePuzzlehuntDescriptor({
			backend: 'postgres',
			guildId: snapshot.guildId,
			huntId: snapshot.huntId,
			name: snapshot.document.name,
			configuration: snapshot.document.configuration,
		});
	} catch (error) {
		throw new HuntContextError(
			409,
			'PostgreSQL hunt setup is incomplete. Inspect the active hunt configuration.',
			{ cause: error }
		);
	}
}

/** An authorized metadata poll keeps the same live hunt warm as a Discord command. */
export async function resolveHuntDescriptor(
	client: BelleBotClient,
	guild: Guild
): Promise<PostgresHuntDescriptor | undefined> {
	const model = await activeModel(client, guild);
	return model && descriptorOf(model);
}

export async function getHuntContext(
	client: BelleBotClient,
	guild: Guild,
	interaction?: Interaction
): Promise<PuzzlehuntContext | undefined> {
	const puzzlehunt = await activeModel(client, guild);
	if (!puzzlehunt) {
		if (interaction?.isRepliable()) {
			const content =
				'No active PostgreSQL hunt exists for this guild. Check the active selection or use /create for a new server.';
			if (interaction.deferred || interaction.replied) {
				await interaction.editReply(content);
			} else {
				await interaction.reply(content);
			}
		}
		return undefined;
	}
	const admin = uniqueHuntAdminChannel(guild);
	if (puzzlehunt.isPending) {
		await puzzlehunt.flush();
	}
	const descriptor = descriptorOf(puzzlehunt);
	const address: HuntScope = {
		guildId: snowflake(descriptor.guildId),
		huntId: descriptor.huntId,
	};
	const { googleFolderId, indexId, allPuzzlesRoleId } =
		descriptor.configuration;
	return {
		address,
		adminChannelId: admin.id,
		name: descriptor.name,
		googleFolderId,
		indexId,
		allPuzzlesRoleId,
		puzzlehunt,
	};
}
