// Require the necessary discord.js classes
import registerDebug from 'debug';
import {
	Client,
	Collection,
	GatewayIntentBits,
	Interaction,
	MessageFlags,
	NonThreadGuildBasedChannel,
} from 'discord.js';
import * as commandsModule from './commands/index.js';
import * as interactionsModule from './interactions/index.js';
import type { Command } from './commands/types.js';
import { dispatchInteraction, indexControls } from './interaction-dispatch.js';
import { getHuntContext, HuntContextError } from './puzzlehunt-context.js';
import {
	IPuzzlehuntProvider,
	PendingPostgresWriteError,
} from './puzzlehunt-provider.js';
import type { PostgresHuntBackend } from './postgres-hunt.js';
import { guildRoute } from './guild-routing.js';
import { botLog } from './bot-log.js';

const debugTaskqueue = registerDebug('belle-bot:taskqueue');

export type AsyncWorkTypes = 'command' | 'channelUpdate' | 'startup';

/**
 * Discord command/event host with per-guild work admission.
 *
 * @remarks
 * PostgreSQL guild commands and channel events serialize within this
 * process, including simultaneous creates. Interactions are deferred before
 * waiting for the queue. This is not a distributed hunt-setup lock.
 */
export interface BelleBotClient extends Client<boolean> {
	commands: Collection<string, Command>;
	interactions: ReturnType<typeof indexControls>;
	puzzlehuntProvider: IPuzzlehuntProvider;
	postgresHunt: PostgresHuntBackend;
	getPostgresHuntForGuild(guildId: string): PostgresHuntBackend | undefined;
	/** Resolves after Discord login, identity verification, and worker startup. */
	postgresStartup: Promise<void>;
	isGuildAllowed(guildId: string): boolean;
	/**
	 * Stop admission, settle visible work, and release owned backend resources.
	 *
	 * @remarks
	 * Admitted commands/events and their error notifications settle before worker
	 * shutdown. The worker releases ownership before provider resources and the
	 * PostgreSQL pool close, followed by the Discord client. Cleanup continues
	 * through failures and rejects with aggregate diagnostics.
	 * The entrypoint closes metadata HTTP admission on SIGINT/SIGTERM alongside
	 * this operation and reports a nonzero exit status on cleanup failure.
	 */
	shutdown(): Promise<void>;
	/**
	 * Pushes a set of asynchronous work onto the client.
	 * Errors will be surfaced as determined by {@link ClientOptions.onError}.
	 */
	pushAsyncWork(
		name: AsyncWorkTypes,
		work: Promise<unknown>,
		interaction?: Interaction
	): void;

	/**
	 * Ensures all pending interactions/commands have been processed.
	 *
	 * Failures are collected after all admitted work and error notifications settle.
	 */
	ensurePendingWorkProcessed(): Promise<void>;
}

function getCommandsCollection(): Collection<string, Command> {
	const commands = new Collection<string, Command>();
	for (const commandImport of Object.values(commandsModule)) {
		commands.set(commandImport.data.name, commandImport);
	}
	return commands;
}

export interface ClientOptions {
	puzzlehuntProvider: IPuzzlehuntProvider;
	postgresHunt: PostgresHuntBackend;
	/**
	 * Discord token to use for login.
	 */
	token: string;

	/**
	 * List of server IDs that the bot should process interactions on.
	 * If undefined, the bot will process interactions on all servers it is a member of.
	 */
	allowList?: string[];

	/**
	 * List of server IDs that the bot should ignore interactions on.
	 */
	blockList?: string[];

	/**
	 * Optional base discord client to use rather than initializing a new one.
	 *
	 * This is primarily useful for tests to set up mocks.
	 */
	baseClient?: Client;

	/**
	 * Policy to apply when errors are encountered in interactions or events.
	 *
	 * By default, errors are logged to the console and the user is notified of the error
	 * when the user was performing an interaction.
	 * @returns
	 */
	onError?: (
		error: Error,
		source: AsyncWorkTypes,
		interaction?: Interaction
	) => Promise<void>;
}

export function createClient({
	puzzlehuntProvider,
	postgresHunt,
	token,
	allowList,
	blockList,
	baseClient,
	onError: onErrorArg,
}: ClientOptions): BelleBotClient {
	const client = (baseClient ??
		new Client({ intents: [GatewayIntentBits.Guilds] })) as BelleBotClient;
	const onError = onErrorArg ?? surfaceError;
	client.commands = getCommandsCollection();
	client.interactions = indexControls(Object.values(interactionsModule));
	client.puzzlehuntProvider = puzzlehuntProvider;
	const shouldProcessInteraction = guildRoute(allowList, blockList);
	client.postgresHunt = postgresHunt;
	client.getPostgresHuntForGuild = (guildId) =>
		shouldProcessInteraction(guildId) ? client.postgresHunt : undefined;
	let stopping = false;
	let accepting = false;
	let cancelGatewayWait: (() => void) | undefined;
	let shutdown: Promise<void> | undefined;
	const guildWork = new Map<string, Promise<unknown>>();
	function runGuildWork(
		guildId: string,
		run: () => Promise<void>
	): Promise<void> {
		const previous = guildWork.get(guildId) ?? Promise.resolve();
		// Previous failures are surfaced by pushAsyncWork; they must not poison later admission.
		const work = previous.then(run, run);
		guildWork.set(guildId, work);
		const release = () => {
			if (guildWork.get(guildId) === work) {
				guildWork.delete(guildId);
			}
		};
		void work.then(release, release);
		return work;
	}

	const remainingWork = new Map<
		Promise<{ error: unknown } | undefined>,
		string
	>();

	client.pushAsyncWork = (
		name: AsyncWorkTypes,
		work: Promise<unknown>,
		interaction?: Interaction
	): void => {
		debugTaskqueue(`pushing ${name}`);
		const tracked = work
			.then(
				(): undefined => undefined,
				async (error) => {
					try {
						await onError(error, name, interaction);
					} catch (notificationError) {
						botLog(
							'error',
							'discord.work_failed',
							{ source: name },
							error
						);
						botLog(
							'error',
							'discord.notification_failed',
							{ source: name },
							notificationError
						);
					}
					return { error };
				}
			)
			.finally(() => {
				remainingWork.delete(tracked);
			});
		remainingWork.set(tracked, name);
	};

	client.ensurePendingWorkProcessed = async () => {
		const failures: unknown[] = [];
		while (remainingWork.size > 0) {
			if (debugTaskqueue.enabled) {
				debugTaskqueue(
					`awaiting ${remainingWork.size} promises: ${Array.from(
						remainingWork.values()
					).join(', ')}`
				);
			}
			const results = await Promise.all(Array.from(remainingWork.keys()));
			for (const result of results) {
				if (result !== undefined) {
					failures.push(result.error);
				}
			}
		}
		if (failures.length) {
			throw new AggregateError(failures, 'Bot work failed.');
		}
	};

	client.shutdown = () =>
		(shutdown ??= (async () => {
			stopping = true;
			cancelGatewayWait?.();
			const errors: unknown[] = [];
			for (const close of [
				() => client.ensurePendingWorkProcessed(),
				() => postgresHunt.worker.stop(),
				() => puzzlehuntProvider.close?.(),
				() => postgresHunt.close(),
				() => client.destroy(),
			]) {
				try {
					await close();
				} catch (error) {
					errors.push(error);
				}
			}
			if (errors.length) {
				throw new AggregateError(
					errors,
					'Bot shutdown could not settle all work.'
				);
			}
			botLog('info', 'bot.stopped', {});
		})());

	client.isGuildAllowed = shouldProcessInteraction;

	client.on('channelUpdate', (oldChannel, newChannel) => {
		if (
			stopping ||
			!accepting ||
			newChannel.isDMBased() ||
			oldChannel.isDMBased() ||
			!newChannel.isTextBased() ||
			!oldChannel.isTextBased()
		) {
			return;
		}

		const processUpdate = shouldProcessInteraction(newChannel.guildId);
		botLog('info', 'discord.channel_update_routed', {
			guildId: newChannel.guildId,
			decision: processUpdate ? 'process' : 'ignore',
			channelId: processUpdate ? newChannel.id : undefined,
		});
		if (!processUpdate) {
			return;
		}

		client.pushAsyncWork(
			'channelUpdate',
			runGuildWork(newChannel.guildId, () =>
				runChannelUpdate(oldChannel, newChannel)
			)
		);
	});

	client.on('interactionCreate', (interaction) => {
		if (stopping || !accepting || !interaction.guild) {
			return;
		}
		const processInteraction = shouldProcessInteraction(
			interaction.guild.id
		);
		botLog('info', 'discord.interaction_routed', {
			guildId: interaction.guild.id,
			decision: processInteraction ? 'process' : 'ignore',
		});
		if (!processInteraction) {
			return;
		}

		client.pushAsyncWork(
			'command',
			dispatchInteraction(client, interaction, (run) =>
				runGuildWork(interaction.guild.id, run)
			),
			interaction
		);
	});

	async function runChannelUpdate(
		oldChannel: NonThreadGuildBasedChannel,
		newChannel: NonThreadGuildBasedChannel
	): Promise<void> {
		if (
			!newChannel.parentId ||
			!oldChannel.parentId ||
			oldChannel.parentId === newChannel.parentId
		) {
			// Not a reparenting, so nothing to do.
			return;
		}

		const context = await getHuntContext(client, newChannel.guild);
		if (!context) {
			return;
		}
		const { puzzlehunt } = context;
		const puzzle = Array.from(puzzlehunt.puzzles).find(
			(puzzle) => puzzle.discord?.channelId === oldChannel.id
		);
		if (!puzzle) {
			return;
		}

		const findParentRound = (channelId: string) =>
			Array.from(puzzlehunt.rounds).find(
				(round) => round.discord?.channelId === channelId
			);
		const oldParentRound = findParentRound(oldChannel.parentId);
		const newParentRound = findParentRound(newChannel.parentId);
		if (
			oldParentRound &&
			newParentRound &&
			oldParentRound.id !== newParentRound.id
		) {
			puzzlehunt.move(puzzle, newParentRound);
			await puzzlehunt.flush();
		}
	}

	const gateway = new Promise<void>((resolve, reject) => {
		// A signal before clientReady must not wait on login to destroy Discord.
		cancelGatewayWait = resolve;
		const ready = new Promise<void>((onReady) =>
			client.once('clientReady', () => {
				onReady();
				if (!stopping) {
					client.pushAsyncWork('startup', client.postgresStartup);
				}
			})
		);
		// Publish the barrier before login can synchronously emit clientReady.
		const login = Promise.resolve().then(() =>
			stopping ? undefined : client.login(token)
		);
		Promise.all([ready, login]).then(() => resolve(), reject);
	});
	client.postgresStartup = gateway.then(async () => {
		if (stopping) {
			return;
		}
		if (!client.user?.id || client.user.id !== process.env.CLIENT_ID) {
			throw new Error(
				'Logged-in Discord bot does not match CLIENT_ID; PostgreSQL worker startup refused.'
			);
		}
		await postgresHunt.worker.start();
		if (!stopping) {
			accepting = true;
			botLog('info', 'bot.ready', {});
		}
	});
	return client;
}

async function surfaceError(
	error: Error,
	source: AsyncWorkTypes,
	interaction?: Interaction
): Promise<void> {
	botLog('error', 'discord.work_failed', { source }, error);
	try {
		if (interaction?.isRepliable()) {
			const content =
				error instanceof PendingPostgresWriteError ||
				error instanceof HuntContextError
					? error.message
					: `There was an error while executing a ${source}! No saved-success confirmation is available; inspect the bot logs before repeating the command.`;
			if (interaction.deferred || interaction.replied) {
				await interaction.editReply({ content });
			} else {
				await interaction.reply({
					content,
					flags: MessageFlags.Ephemeral,
				});
			}
		}
	} catch (err) {
		botLog('warn', 'discord.notification_failed', { source }, err);
	}
}
