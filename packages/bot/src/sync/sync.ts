import { isDeepStrictEqual } from 'node:util';
import {
	ChannelType,
	DiscordAPIError,
	Guild,
	MessageFlags,
	OverwriteData,
	OverwriteType,
	TextChannel,
} from 'discord.js';
import { assert, BELLE_USER_ID, getAncestorRounds } from '../utils/index.js';
import {
	generatePuzzleCard,
	generateRoundCard,
	type PinContent,
} from '../utils/pin-cards.js';
import type {
	DocumentNode,
	Puzzle,
	DocumentRound as Round,
} from '@belle-puzzles/puzzlehunt-model';
import { PermissionsBitField, Role } from 'discord.js';
import type { PuzzlehuntContext } from '../puzzlehunt-context.js';

export type SyncUpdateCounts = {
	cardsPosted: number;
	cardsPinned: number;
	cardsEdited: number;
	channelsRenamed: number;
	channelsMoved: number;
	permissionSetsUpdated: number;
};

export function createSyncUpdateCounts(): SyncUpdateCounts {
	return {
		cardsPosted: 0,
		cardsPinned: 0,
		cardsEdited: 0,
		channelsRenamed: 0,
		channelsMoved: 0,
		permissionSetsUpdated: 0,
	};
}

type RecordSyncUpdate = (kind: keyof SyncUpdateCounts) => void;

export type PuzzlehuntSyncContext = Pick<
	PuzzlehuntContext,
	'googleFolderId' | 'indexId' | 'allPuzzlesRoleId' | 'address'
> & {
	/** Counts confirmed Discord writes during a revision render. */
	recordUpdate?: RecordSyncUpdate;
	puzzlehunt: Pick<
		PuzzlehuntContext['puzzlehunt'],
		'guildId' | 'rounds' | 'puzzles'
	> & {
		getRound(id: string): Round;
	};
};

/** Wait for every started integration operation before reporting failure. Promise.all
 * would let a retry or shutdown start while sibling operations are still running. */
export async function settleSync(
	tasks: readonly Promise<unknown>[]
): Promise<void> {
	const settled = await Promise.allSettled(tasks);
	const failed = settled.find((result) => result.status === 'rejected');
	if (failed?.status === 'rejected') {
		throw failed.reason;
	}
}

type DiscordPuzzleIds = { channel: string; role: string };
type DiscordRoundIds = DiscordPuzzleIds & { indexChannel: string };

/**
 * Checkpointing for external Discord resource creation.
 *
 * @remarks
 * Round channels are created concurrently; merge each confirmed field independently
 * and reuse it on retries. Both channel attempts and their checkpoints settle before a
 * round provisioning failure is returned. External creation is not exactly-once: a crash
 * after a Discord request succeeds but before its ID is persisted can still leave an orphan.
 */
export interface DiscordProvisioningOptions {
	/** Previously confirmed resources to reuse, without creating replacements. */
	readonly existing?: Partial<DiscordRoundIds>;
	/**
	 * Await persistence of each confirmed external ID before proceeding.
	 */
	readonly onCreated?: (
		resource: keyof DiscordRoundIds,
		id: string
	) => Promise<void>;
}

/** Create external resources only, without association writes or puzzle-add logs. */
export function provisionDiscordResources(
	context: PuzzlehuntSyncContext,
	guild: Guild,
	node: Puzzle,
	options?: DiscordProvisioningOptions
): Promise<DiscordPuzzleIds>;
export function provisionDiscordResources(
	context: PuzzlehuntSyncContext,
	guild: Guild,
	node: Round,
	options?: DiscordProvisioningOptions
): Promise<DiscordRoundIds>;
export function provisionDiscordResources(
	context: PuzzlehuntSyncContext,
	guild: Guild,
	node: Puzzle | Round,
	options?: DiscordProvisioningOptions
): Promise<DiscordPuzzleIds | DiscordRoundIds>;
export function provisionDiscordResources(
	context: PuzzlehuntSyncContext,
	guild: Guild,
	node: Puzzle | Round,
	options: DiscordProvisioningOptions = {}
): Promise<DiscordPuzzleIds | DiscordRoundIds> {
	return node.type === 'puzzle'
		? createPuzzleChannel(context, guild, node, options)
		: createRoundChannels(context, guild, node, options);
}

async function provisionDiscordResource(
	resource: keyof DiscordRoundIds,
	options: DiscordProvisioningOptions,
	create: () => Promise<{ id: string }>
): Promise<string> {
	const existing = options.existing?.[resource];
	if (existing !== undefined) {
		return existing;
	}
	const { id } = await create();
	await options.onCreated?.(resource, id);
	return id;
}

export const removeDiscordAssociation = async (
	guild: Guild,
	puzzleObj: DocumentNode
): Promise<void> => {
	const { discord: discordInfo } = puzzleObj;
	if (!discordInfo) {
		return;
	}

	const { indexChannelId, roleId, channelId } = discordInfo;
	const remove = async (operation: Promise<unknown>) => {
		try {
			await operation;
		} catch (error) {
			// Discord's unknown-channel/unknown-role responses make tombstone retries safe.
			if (
				!(error instanceof DiscordAPIError) ||
				![10003, 10011].includes(Number(error.code))
			) {
				throw error;
			}
		}
	};
	const tasks = [
		remove(guild.roles.delete(roleId)),
		remove(guild.channels.delete(channelId)),
	];
	if (indexChannelId) {
		tasks.push(remove(guild.channels.delete(indexChannelId)));
	}
	await settleSync(tasks);
};

const createPuzzleChannel = async (
	context: PuzzlehuntSyncContext,
	guild: Guild,
	puzzle: Puzzle,
	options: DiscordProvisioningOptions
): Promise<DiscordPuzzleIds> => {
	const { puzzlehunt } = context;
	const { name, parentId } = puzzle;
	const parent = puzzlehunt.getRound(parentId);
	const role = await provisionDiscordResource('role', options, () =>
		guild.roles.create({
			name,
			mentionable: false,
		})
	);

	const channel = await provisionDiscordResource('channel', options, () =>
		guild.channels.create({
			name,
			parent: parent.discord.channelId,
			permissionOverwrites: getViewPermissions(context, puzzle, role),
		})
	);

	return { role, channel };
};

const createRoundChannels = async (
	context: PuzzlehuntSyncContext,
	guild: Guild,
	round: Round,
	options: DiscordProvisioningOptions
): Promise<DiscordRoundIds> => {
	const { indexId } = context;
	const { name } = round;

	const role = await provisionDiscordResource('role', options, () =>
		guild.roles.create({
			name,
			mentionable: false,
		})
	);

	const permissionOverwrites = getViewPermissions(context, round, role);
	// Settle both checkpoints before surfacing a failure so retries can reuse either result.
	const [categoryChannel, indexChannel] = await Promise.allSettled([
		provisionDiscordResource('channel', options, () =>
			guild.channels.create({
				type: ChannelType.GuildCategory,
				name,
				permissionOverwrites,
			})
		),
		provisionDiscordResource('indexChannel', options, () =>
			guild.channels.create({
				name: `${name}-puzzles`,
				parent: indexId,
				permissionOverwrites: [
					{
						id: guild.id,
						deny: [PermissionsBitField.Flags.SendMessages],
						type: OverwriteType.Role,
					},
					{
						id: BELLE_USER_ID,
						allow: [PermissionsBitField.Flags.SendMessages],
						type: OverwriteType.Member,
					},
				],
			})
		),
	]);
	if (categoryChannel.status === 'rejected') {
		throw categoryChannel.reason;
	}
	if (indexChannel.status === 'rejected') {
		throw indexChannel.reason;
	}

	return {
		role,
		channel: categoryChannel.value,
		indexChannel: indexChannel.value,
	};
};

export async function syncRoles(
	context: PuzzlehuntSyncContext,
	guild: Guild,
	puzzleObj: Round | Puzzle
): Promise<void> {
	const channel = guild.channels.cache.get(puzzleObj.discord.channelId);
	const permissionOverwrites = getViewPermissions(
		context,
		puzzleObj,
		puzzleObj.discord.roleId
	);
	assert(
		channel.type === ChannelType.GuildText ||
			channel.type === ChannelType.GuildCategory,
		'Puzzle channel should be text or category.'
	);

	const currentOverwrites = channel.permissionOverwrites.cache;
	const hasEquivalentPermissions = () => {
		if (permissionOverwrites.length !== currentOverwrites.size) {
			return false;
		}

		for (const overwrite of permissionOverwrites) {
			const current = currentOverwrites.get(
				typeof overwrite.id === 'string'
					? overwrite.id
					: overwrite.id.id
			);

			if (
				!current ||
				current.allow.bitfield !==
					PermissionsBitField.resolve(overwrite.allow ?? []) ||
				current.deny.bitfield !==
					PermissionsBitField.resolve(overwrite.deny ?? [])
				// Don't bother comparing types. Only changes whether override is for a role or member, but id comparison there is sufficient.
				// current.type !== overwrite.type
			) {
				return false;
			}
		}
		return true;
	};

	if (!hasEquivalentPermissions()) {
		await channel.permissionOverwrites.set(permissionOverwrites);
		context.recordUpdate?.('permissionSetsUpdated');
	}
}

export const syncChannel = (
	context: PuzzlehuntSyncContext,
	guild: Guild,
	puzzleObj: Puzzle | Round
): Promise<void> => {
	return puzzleObj.type === 'puzzle'
		? syncPuzzleChannel(context, guild, puzzleObj)
		: syncRoundChannels(context, guild, puzzleObj);
};

async function syncPuzzleChannel(
	context: PuzzlehuntSyncContext,
	guild: Guild,
	puzzle: Puzzle
): Promise<void> {
	const channel = guild.channels.cache.get(puzzle.discord.channelId);
	assert(
		channel.type === ChannelType.GuildText,
		'Expected puzzle to have a text channel.'
	);

	const updateChannelName = async () => {
		let expectedChannelName = puzzle.name
			.toLocaleLowerCase()
			.replaceAll(' ', '-');
		if (puzzle.answer !== undefined) {
			expectedChannelName = `solved-${expectedChannelName}`;
		}
		if (channel.name !== expectedChannelName) {
			await channel.setName(expectedChannelName);
			context.recordUpdate?.('channelsRenamed');
		}
	};
	const updateParent = async () => {
		const parentId = context.puzzlehunt.getRound(puzzle.parentId).discord
			.channelId;
		if (channel.parentId !== parentId) {
			await channel.setParent(parentId, { lockPermissions: false });
			context.recordUpdate?.('channelsMoved');
		}
	};

	await settleSync([
		updateChannelName(),
		syncPin(
			channel,
			generatePuzzleCard(
				puzzle,
				context.puzzlehunt,
				context.address.huntId
			),
			context.recordUpdate
		),
		updateParent(),
	]);
}

async function syncRoundChannels(
	context: PuzzlehuntSyncContext,
	guild: Guild,
	round: Round
): Promise<void> {
	const indexChannel = guild.channels.cache.get(round.discord.indexChannelId);
	assert(
		indexChannel.type === ChannelType.GuildText,
		'Expected round index channel to be a text channel.'
	);
	const channel = guild.channels.cache.get(round.discord.channelId);
	assert(
		channel.type === ChannelType.GuildCategory,
		'Expected round to have a category channel.'
	);

	const updateCategoryChannelName = async () => {
		let expectedChannelName = round.name
			.toLocaleLowerCase()
			.replaceAll(' ', '-');
		if (channel.name !== expectedChannelName) {
			await channel.setName(expectedChannelName);
			context.recordUpdate?.('channelsRenamed');
		}
	};

	const updateIndexChannelName = async () => {
		let expectedChannelName = `${round.name
			.toLocaleLowerCase()
			.replaceAll(' ', '-')}-puzzles`;
		if (indexChannel.name !== expectedChannelName) {
			await indexChannel.setName(expectedChannelName);
			context.recordUpdate?.('channelsRenamed');
		}
	};

	await settleSync([
		syncPin(
			indexChannel,
			generateRoundCard(round, context.puzzlehunt),
			context.recordUpdate
		),
		updateCategoryChannelName(),
		updateIndexChannelName(),
	]);
}

// Discord assigns numeric component IDs and may echo defaults omitted by the builder.
// Compare the wire representations, preserving interactive custom_ids and array order.
function comparableComponents(components: readonly unknown[]): unknown {
	return JSON.parse(
		JSON.stringify(components, (key, value: unknown) =>
			(key === 'id' && (typeof value === 'number' || value === null)) ||
			(key === 'accent_color' && value === null) ||
			((key === 'spoiler' || key === 'disabled' || key === 'animated') &&
				value === false) ||
			(key === 'spacing' && value === 1) ||
			(key === 'divider' && value === true)
				? undefined
				: value
		)
	);
}

async function syncPin(
	channel: TextChannel,
	card: PinContent,
	recordUpdate?: RecordSyncUpdate
): Promise<void> {
	const pins = await channel.messages.fetchPinned();
	// A solver may also have pinned a bot announcement. Only upgrade hunt cards.
	const pin = pins.find(
		(message) =>
			message.author.id === BELLE_USER_ID &&
			(message.flags.has(MessageFlags.IsComponentsV2) ||
				message.embeds.some(
					(embed) =>
						embed.title === 'List of Puzzles' ||
						embed.fields.some(
							(field) => field.name === 'Puzzle Page'
						)
				))
	);
	if (!pin) {
		const message = await channel.send(card);
		recordUpdate?.('cardsPosted');
		await message.pin();
		recordUpdate?.('cardsPinned');
	} else if (!pin.flags.has(MessageFlags.IsComponentsV2)) {
		// Upgrade the legacy embed in place so message links and the pin survive.
		await pin.edit({ ...card, embeds: [] });
		recordUpdate?.('cardsEdited');
	} else if (
		!isDeepStrictEqual(
			comparableComponents(pin.components),
			comparableComponents(card.components)
		)
	) {
		await pin.edit(card);
		recordUpdate?.('cardsEdited');
	}
}

/** Permission updates resolve ancestor roles from the current model. */
function getViewPermissions(
	context: PuzzlehuntSyncContext,
	puzzleObj: Puzzle | Round,
	puzzleObjRole: Role | string
): OverwriteData[] {
	const { puzzlehunt, allPuzzlesRoleId } = context;
	const allowRoles = [puzzleObjRole, allPuzzlesRoleId];
	if (puzzleObj.parentId !== undefined) {
		const parent = puzzlehunt.getRound(puzzleObj.parentId);
		allowRoles.push(
			...getAncestorRounds(puzzlehunt, parent).map(
				(round) => round.discord.roleId
			)
		);
	}

	// Specifying type here probably shouldn't be necessary, but some issues on discord.js suggest it may be
	// (see e.g. https://github.com/discordjs/discord.js/issues/8686).
	return [
		{
			id: BELLE_USER_ID,
			allow: [PermissionsBitField.Flags.ViewChannel],
			type: OverwriteType.Member,
		},
		{
			id: puzzlehunt.guildId,
			deny: [PermissionsBitField.Flags.ViewChannel],
			type: OverwriteType.Role,
		},
		...allowRoles.map((role) => ({
			id: role,
			allow: [PermissionsBitField.Flags.ViewChannel],
			type: OverwriteType.Role,
		})),
	];
}

export class ResyncError extends Error {}

/** Refresh existing associations only. Either round channel identifies the same round. */
export async function resyncHunt(
	context: PuzzlehuntSyncContext,
	guild: Guild,
	channelId?: string
): Promise<void> {
	const { puzzlehunt } = context;
	if (puzzlehunt.guildId !== guild.id) {
		throw new ResyncError('The active hunt belongs to another guild.');
	}

	const targets = [...puzzlehunt.rounds, ...puzzlehunt.puzzles].filter(
		(node) =>
			node.discord &&
			(channelId === undefined ||
				node.discord.channelId === channelId ||
				(node.type === 'round' &&
					node.discord.indexChannelId === channelId))
	);
	if (channelId !== undefined && !targets.length) {
		throw new ResyncError(
			'That channel is not associated with the active hunt in this guild.'
		);
	}

	const results = await Promise.all(
		targets.map(async (node) => {
			const ids = [node.discord.channelId];
			if (node.type === 'round') {
				ids.push(node.discord.indexChannelId);
			}
			const missing = ids.find((id) => !guild.channels.cache.has(id));
			if (missing) {
				return new Error(
					`Channel <#${missing}> is missing or unavailable in this guild.`
				);
			}
			try {
				await syncCurrentNode(context, guild, node);
			} catch (cause) {
				const id = channelId ?? node.discord.channelId;
				return new Error(`Could not resync <#${id}>.`, { cause });
			}
		})
	);
	const failures = results.filter((e): e is Error => e !== undefined);
	if (failures.length) {
		throw new ResyncError(
			`${failures.length} of ${targets.length} resync targets failed. ${failures[0].message}`,
			{ cause: new AggregateError(failures) }
		);
	}
}

/**
 * Update existing Discord channels, embeds, and role permissions to match the
 * supplied puzzle or round. The node and required ancestors must already have
 * Discord associations; this does not provision resources or write to the hunt.
 */
export async function syncCurrentNode(
	context: PuzzlehuntSyncContext,
	guild: Guild,
	node: Puzzle | Round
): Promise<void> {
	await settleSync([
		syncChannel(context, guild, node),
		syncRoles(context, guild, node),
	]);
}
