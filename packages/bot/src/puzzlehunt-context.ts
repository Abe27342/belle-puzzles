import {
	snowflake,
	HuntCommandError,
	type HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';
import {
	parsePuzzlehuntPin,
	parsePuzzlehuntDescriptor,
	HuntHttpError,
	type PuzzlehuntDescriptor,
	type FluidHuntPin,
} from '@belle-puzzles/puzzlehunt-model/http';
import { queue } from 'async';
import type { Message } from 'discord.js';
import { Guild, Interaction } from 'discord.js';
import { getHuntContextMessage } from './utils/index.js';
import { makeViewChangeHandler } from './sync/viewChangeHandler.js';
import type { BelleBotClient } from './client.js';
import type { IPuzzlehunt } from '@belle-puzzles/puzzlehunt-model';
import type { HuntAddress } from './puzzlehunt-provider.js';

export type SerializedPuzzlehuntContext = FluidHuntPin;

export interface PuzzlehuntContext {
	address: HuntAddress;
	puzzlehunt: IPuzzlehunt;
	huntContextMessage: Message<true>;
	name: string;
	googleFolderId: string;
	indexId: string;
	allPuzzlesRoleId: string;
}

/** PostgreSQL's worker owns provisioning and event logs; Fluid's bot listener does both. */
export function botOwnsIntegrations(context: PuzzlehuntContext): boolean {
	return context.address.backend === 'fluid';
}

export class HuntContextError extends Error {
	constructor(
		public readonly status: number,
		message: string,
		options?: ErrorOptions
	) {
		super(message, options);
	}
}

/** Resolves public metadata without loading a model or subscribing to Fluid changes. */
export async function resolveHuntDescriptor(
	client: BelleBotClient,
	guild: Guild,
	interaction?: Interaction
): Promise<
	{ descriptor: PuzzlehuntDescriptor; message: Message<true> } | undefined
> {
	const message = await getHuntContextMessage(guild, interaction);
	if (!message) {
		if (
			guild.channels.cache.some(
				(channel) => channel.name === 'belle-bot-admin'
			)
		) {
			throw new HuntContextError(
				409,
				'Incomplete or ambiguous hunt setup: no unique backend pin. Inspect the admin channel; do not rerun /create.'
			);
		}
		return undefined;
	}
	let pin: ReturnType<typeof parsePuzzlehuntPin>;
	try {
		pin = parsePuzzlehuntPin(JSON.parse(message.content));
	} catch (error) {
		throw new HuntContextError(
			409,
			'Invalid or incomplete backend pin; inspect the admin channel. Do not rerun /create.',
			{ cause: error }
		);
	}
	if ('backend' in pin && pin.guildId !== guild.id) {
		throw new HuntContextError(
			409,
			'PostgreSQL backend pin belongs to another guild.'
		);
	}
	const legacy =
		'backend' in pin
			? undefined
			: { descriptor: { backend: 'fluid' as const, ...pin }, message };
	const postgres = client.getPostgresHuntForGuild(guild.id);
	if (!client.isGuildAllowed(guild.id)) {
		throw new HuntContextError(403, 'The bot is disabled for this guild.');
	}
	if (!postgres) {
		if (legacy) return legacy; // Standalone Fluid-only bot.
		throw new HuntContextError(
			403,
			'PostgreSQL is disabled for this guild; the existing hunt will not be replaced or loaded as Fluid.'
		);
	}
	let snapshot: HuntSnapshot;
	try {
		snapshot = await postgres.documents.readActive(guild.id);
	} catch (error) {
		// Only a confirmed missing active hunt is safe to route back to Fluid.
		const missing =
			error instanceof HuntCommandError && error.code === 'not-found';
		if (missing && legacy) return legacy;
		if (
			missing ||
			(!legacy && error instanceof HuntHttpError && error.status === 404)
		) {
			throw new HuntContextError(
				404,
				'No active PostgreSQL hunt exists for this guild.'
			);
		}
		throw new HuntContextError(
			503,
			'The puzzlehunt service could not resolve the active hunt.',
			{ cause: error }
		);
	}
	try {
		const descriptor = parsePuzzlehuntDescriptor({
			backend: 'postgres',
			guildId: snapshot.guildId,
			huntId: snapshot.huntId,
			name: snapshot.document.name,
			configuration: snapshot.document.configuration,
		});
		return { descriptor, message };
	} catch (error) {
		throw new HuntContextError(
			409,
			'PostgreSQL hunt setup is incomplete. Inspect the database and Discord resources to troubleshoot.',
			{ cause: error }
		);
	}
}

// undefined indicates hunt context could not be found / erroneous state that was communicated
// to the user. Do not dispatch further commands.
export async function getHuntContext(
	client: BelleBotClient,
	guild: Guild,
	interaction?: Interaction
): Promise<PuzzlehuntContext | undefined> {
	const resolved = await resolveHuntDescriptor(client, guild, interaction);
	if (!resolved) return undefined;
	return openHuntContext(client, resolved.descriptor, resolved.message);
}

/** Called for command opens, and for website polls that need a live Fluid listener. */
export async function openHuntContext(
	client: BelleBotClient,
	descriptor: PuzzlehuntDescriptor,
	adminMessage: Message<true>
): Promise<PuzzlehuntContext> {
	const address: HuntAddress =
		descriptor.backend === 'fluid'
			? { backend: 'fluid', fluidFileId: descriptor.fluidFileId }
			: {
					backend: 'postgres',
					guildId: snowflake(descriptor.guildId),
					huntId: descriptor.huntId,
			  };
	const { googleFolderId, indexId, allPuzzlesRoleId } =
		descriptor.backend === 'fluid' ? descriptor : descriptor.configuration;
	const context = {
		address,
		name: descriptor.name,
		googleFolderId,
		indexId,
		allPuzzlesRoleId,
		huntContextMessage: adminMessage,
	};
	const puzzlehunt = await client.puzzlehuntProvider.getPuzzlehunt(
		address,
		(puzzlehunt) => {
			console.log(
				`Opening file ${JSON.stringify(
					address
				)} and listening for changes.`
			);
			const getGuild = () => client.guilds.cache.get(puzzlehunt.guildId);
			const viewChangeHandler = makeViewChangeHandler(
				{
					...context,
					puzzlehunt,
				},
				getGuild
			);

			// TODO: Verify error surfacing works here--I believe it does, but didn't explicitly test
			// after using this task queue.
			const viewUpdateQ = queue<() => Promise<unknown>, Error>(
				async (task, callback) => {
					try {
						await task();
						callback?.();
					} catch (error) {
						callback?.(error);
					}
				},
				1
			);

			puzzlehunt.subscribeChanges((event) => {
				// In addition to the bot sync tracking mechanism, we also execute any concurrent view
				// updates we receive in serial. This assumption could be removed if sync logic was a bit more robust,
				// but the perf considerations from doing this are pretty negligible--website puzzle adds
				// will already come in as a single change event due to call of `addPuzzles` and `addRounds`,
				// so this just means we don't parallelize puzzle adds from different clients interacting
				// with the bot/website.
				viewUpdateQ.push(() => {
					const workload = viewChangeHandler(event);
					client.pushAsyncWork('viewChange', workload);
					return workload;
				});

				client.pushAsyncWork('viewChange', viewUpdateQ.drain());
			});
		}
	);
	return { ...context, puzzlehunt };
}
