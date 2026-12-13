import { describe, it, beforeAll, expect, vi } from 'vitest';
import {
	ChannelType,
	ComponentType,
	MessageFlags,
	OverwriteType,
	PermissionsBitField,
	Routes,
} from 'discord.js';
import type { IServerState, PermissionOverwriteData } from './mockDiscord.js';
import { usePostgresBotHunts } from './postgresBotHunt.js';
import {
	diffPuzzlehuntViews,
	PuzzlehuntModel,
} from '@belle-puzzles/puzzlehunt-model/model';
import { BELLE_USER_ID } from '../utils/index.js';
import { calculateChangeWork } from '../sync/viewChangeHandler.js';
import {
	provisionDiscordResources,
	resyncHunt,
	type DiscordProvisioningOptions,
} from '../sync/sync.js';
vi.mock('../integrations/google.js');

function pinnedCard(server: IServerState, channelId: string) {
	const pins = server.messages
		.get(channelId)
		.filter((message) => message.pinned);
	expect(pins).toHaveLength(1);
	expect(pins[0].flags & MessageFlags.IsComponentsV2).toBeTruthy();
	return JSON.stringify(pins[0].components);
}

describe('Resource provisioning', () => {
	const createHunt = usePostgresBotHunts();

	async function createContext() {
		const { discord, documents, reconcile, getContext } =
			await createHunt();
		const guild = discord.getGuild();
		const context = await getContext();
		const puzzlehunt = await PuzzlehuntModel.load(
			documents,
			context.address
		);
		return {
			context: { ...context, puzzlehunt },
			guild,
			serverState: discord.serverState,
			async sync() {
				await puzzlehunt.flush();
				await reconcile();
				await puzzlehunt.refresh();
			},
		};
	}

	it('schedules surviving parents and descendants on moves and removals', async () => {
		const { context } = await createContext();
		const { puzzlehunt } = context;
		const first = puzzlehunt.addRound('First', '');
		const second = puzzlehunt.addRound('Second', '');
		const third = puzzlehunt.addRound('Third', '');
		const moved = puzzlehunt.addRound('Moved', '', first);
		const nested = puzzlehunt.addRound('Nested', '', moved);
		const descendant = puzzlehunt.addPuzzle('Descendant', '', nested);
		const incoming = puzzlehunt.addPuzzle('Incoming', '', first);
		const removed = puzzlehunt.addPuzzle('Removed', '', third);
		await puzzlehunt.flush();
		const before = puzzlehunt.view;
		puzzlehunt.move(moved, second);
		puzzlehunt.move(incoming, nested);
		puzzlehunt.delete(removed);
		await puzzlehunt.flush();
		const work = calculateChangeWork(
			diffPuzzlehuntViews(before, puzzlehunt.view)
		);

		expect(new Set(work.channelsToSync.map((node) => node.id))).toEqual(
			new Set([
				moved.id,
				first.id,
				second.id,
				third.id,
				incoming.id,
				nested.id,
				descendant.id,
			])
		);
		expect(new Set(work.rolesToSync.map((node) => node.id))).toEqual(
			new Set([moved.id, nested.id, descendant.id, incoming.id])
		);
	});

	it('awaits each provisioning checkpoint and reuses confirmed IDs after a failure', async () => {
		const { context, guild, serverState } = await createContext();
		const round = context.puzzlehunt.addRound('Round', '');
		await context.puzzlehunt.flush();
		const existing: NonNullable<DiscordProvisioningOptions['existing']> =
			{};
		const createChannel = vi.spyOn(guild.channels, 'create');
		const createRole = vi.spyOn(guild.roles, 'create');
		const failure = new Error('Checkpoint failed');
		try {
			await expect(
				provisionDiscordResources(context, guild, round, {
					onCreated: async (resource, id) => {
						expect(resource).toBe('role');
						expect(createChannel).not.toHaveBeenCalled();
						await Promise.resolve();
						existing[resource] = id;
						throw failure;
					},
				})
			).rejects.toBe(failure);
			expect(createChannel).not.toHaveBeenCalled();
			expect(createRole).toHaveBeenCalledTimes(1);

			const onCreated = vi.fn<
				NonNullable<DiscordProvisioningOptions['onCreated']>
			>(async (resource, id) => {
				await Promise.resolve();
				existing[resource] = id;
			});
			const result = await provisionDiscordResources(
				context,
				guild,
				round,
				{ existing, onCreated }
			);
			expect(createRole).toHaveBeenCalledTimes(1);
			expect(createChannel).toHaveBeenCalledTimes(2);
			expect(onCreated).toHaveBeenCalledTimes(2);
			expect(result).toEqual(existing);
			expect(
				context.puzzlehunt.getRound(round.id).discord
			).toBeUndefined();
			expect(serverState.findChannelBy('id', existing.channel).type).toBe(
				ChannelType.GuildCategory
			);

			await expect(
				provisionDiscordResources(context, guild, round, {
					existing,
					onCreated,
				})
			).resolves.toEqual(result);
			expect(createRole).toHaveBeenCalledTimes(1);
			expect(createChannel).toHaveBeenCalledTimes(2);
			expect(onCreated).toHaveBeenCalledTimes(2);
		} finally {
			createChannel.mockRestore();
			createRole.mockRestore();
		}
	});

	it('settles successful round-channel checkpoints before reporting a sibling failure', async () => {
		const { context, guild } = await createContext();
		const round = context.puzzlehunt.addRound('Round', '');
		await context.puzzlehunt.flush();
		const existing: NonNullable<DiscordProvisioningOptions['existing']> =
			{};
		const createChannel = guild.channels.create.bind(guild.channels);
		const createChannelSpy = vi.spyOn(guild.channels, 'create');
		const failure = new Error('Index channel creation failed');
		createChannelSpy.mockImplementation((options) =>
			options.name === 'Round-puzzles'
				? Promise.reject(failure)
				: createChannel(options)
		);
		let releaseCheckpoint: () => void;
		const checkpoint = new Promise<void>((resolve) => {
			releaseCheckpoint = resolve;
		});
		let checkpointStarted: () => void;
		const started = new Promise<void>((resolve) => {
			checkpointStarted = resolve;
		});
		let settled = false;
		try {
			const provisioning = provisionDiscordResources(
				context,
				guild,
				round,
				{
					onCreated: async (resource, id) => {
						if (resource === 'channel') {
							checkpointStarted();
							await checkpoint;
						}
						existing[resource] = id;
					},
				}
			).then(
				() => {
					settled = true;
					throw new Error('Expected provisioning to fail');
				},
				(error: unknown) => {
					settled = true;
					return error;
				}
			);
			await started;
			await new Promise<void>((resolve) => setTimeout(resolve, 0));
			expect(settled).toBe(false);
			releaseCheckpoint();
			expect(await provisioning).toBe(failure);
			expect(existing.role).toBeDefined();
			expect(existing.channel).toBeDefined();
			expect(existing.indexChannel).toBeUndefined();

			createChannelSpy.mockImplementation(createChannel);
			createChannelSpy.mockClear();
			await provisionDiscordResources(context, guild, round, {
				existing,
			});
			expect(createChannelSpy).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({ name: 'Round-puzzles' })
			);
		} finally {
			releaseCheckpoint();
			createChannelSpy.mockRestore();
		}
	});

	it('provisions a pending puzzle under its current parent, not its parent at add time', async () => {
		const { context, guild, sync } = await createContext();
		const { puzzlehunt } = context;
		const first = puzzlehunt.addRound('First', '');
		const second = puzzlehunt.addRound('Second', '');
		await sync();

		const puzzle = puzzlehunt.addPuzzle('Puzzle', '', first);
		await puzzlehunt.flush();
		puzzlehunt.move(puzzle, second);
		const create = vi.spyOn(guild.channels, 'create');
		try {
			await sync();
			const { channelId, roleId } = puzzlehunt.getRound(
				second.id
			).discord;
			expect(create).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({
					parent: channelId,
					permissionOverwrites: expect.arrayContaining([
						expect.objectContaining({ id: roleId }),
					]),
				})
			);
		} finally {
			create.mockRestore();
		}
	});

	it('renders current names, children, and parent links across coalesced edits', async () => {
		const { context, serverState, sync } = await createContext();
		const { puzzlehunt } = context;
		const root = puzzlehunt.addRound('Root', '');
		const round = puzzlehunt.addRound('Round', '', root);
		const puzzle = puzzlehunt.addPuzzle('Puzzle', '', round);
		await sync();
		puzzlehunt.changeName(round, 'Event round');
		puzzlehunt.changeName(puzzle, 'Event puzzle');
		await puzzlehunt.flush();
		puzzlehunt.changeName(round, 'Current round');
		puzzlehunt.changeName(puzzle, 'Current puzzle');
		puzzlehunt.updateStatus(puzzle, 'Working');
		puzzlehunt.addPuzzle('New puzzle', '', round);
		puzzlehunt.changeName(root, 'Current root');
		await sync();

		const currentRound = puzzlehunt.getRound(round.id);
		const currentPuzzle = puzzlehunt.getPuzzle(puzzle.id);
		expect(
			serverState.findChannelBy('id', currentRound.discord.channelId).name
		).toBe('current-round');
		const roundCard = pinnedCard(
			serverState,
			currentRound.discord.indexChannelId
		);
		expect(roundCard).toContain('Current puzzle');
		expect(roundCard).toContain('New puzzle');
		expect(roundCard).not.toContain('Event puzzle');
		const puzzleCard = pinnedCard(
			serverState,
			currentPuzzle.discord.channelId
		);
		expect(puzzleCard).toContain('Current puzzle');
		expect(puzzleCard).toContain('Current round');
		expect(puzzleCard).toContain('Current root');
		expect(puzzleCard).toContain('Working');
	});

	it('updates both parent indexes and permissions for equal-count exchanges', async () => {
		const { context, serverState, sync } = await createContext();
		const { puzzlehunt } = context;
		const firstRound = puzzlehunt.addRound('First round', '');
		const secondRound = puzzlehunt.addRound('Second round', '');
		const first = puzzlehunt.addPuzzle('First puzzle', '', firstRound);
		const second = puzzlehunt.addPuzzle('Second puzzle', '', secondRound);
		await sync();
		const before = puzzlehunt.view;
		puzzlehunt.move(first, secondRound);
		puzzlehunt.move(second, firstRound);
		await sync();
		const after = puzzlehunt.view;
		expect(after.rounds.map((round) => round.children.length)).toEqual(
			before.rounds.map((round) => round.children.length)
		);

		for (const [puzzle, parent, oldParent] of [
			[
				puzzlehunt.getPuzzle(first.id),
				puzzlehunt.getRound(secondRound.id),
				puzzlehunt.getRound(firstRound.id),
			],
			[
				puzzlehunt.getPuzzle(second.id),
				puzzlehunt.getRound(firstRound.id),
				puzzlehunt.getRound(secondRound.id),
			],
		] as const) {
			const permissionRoles = serverState
				.findChannelBy('id', puzzle.discord.channelId)
				.permission_overwrites.map((overwrite) => overwrite.id);
			expect(permissionRoles).toContain(parent.discord.roleId);
			expect(permissionRoles).not.toContain(oldParent.discord.roleId);
			expect(
				pinnedCard(serverState, parent.discord.indexChannelId)
			).toContain(puzzle.name);
			expect(
				pinnedCard(serverState, oldParent.discord.indexChannelId)
			).not.toContain(puzzle.name);
		}
	});

	it('updates descendant permissions and pins after a round move without renaming the puzzle channel', async () => {
		const { context, serverState, guild, sync } = await createContext();
		const { puzzlehunt } = context;
		const root = puzzlehunt.addRound('Root', '');
		const destination = puzzlehunt.addRound('Destination', '');
		const moved = puzzlehunt.addRound('Moved', '', root);
		const puzzle = puzzlehunt.addPuzzle('Hidden Cipher', '', moved);
		await sync();
		const channelId = puzzlehunt.getPuzzle(puzzle.id).discord.channelId;
		expect(serverState.findChannelBy('id', channelId).name).toBe(
			'hidden-cipher'
		);
		expect(pinnedCard(serverState, channelId)).toContain('Root');

		const patch = vi.spyOn(guild.client.rest, 'patch');
		patch.mockClear();
		puzzlehunt.move(moved, destination);
		await sync();

		const currentMoved = puzzlehunt.getRound(moved.id);
		const currentDestination = puzzlehunt.getRound(destination.id);
		const currentRoot = puzzlehunt.getRound(root.id);
		for (const node of [currentMoved, puzzlehunt.getPuzzle(puzzle.id)]) {
			const permissionRoles = serverState
				.findChannelBy('id', node.discord.channelId)
				.permission_overwrites.map((overwrite) => overwrite.id);
			expect(permissionRoles).toContain(
				currentDestination.discord.roleId
			);
			expect(permissionRoles).not.toContain(currentRoot.discord.roleId);
		}
		const puzzlePin = pinnedCard(serverState, channelId);
		expect(puzzlePin).toContain('Destination');
		expect(puzzlePin).not.toContain('Root');
		expect(patch).not.toHaveBeenCalledWith(
			Routes.channel(channelId),
			expect.objectContaining({
				body: expect.objectContaining({ name: expect.any(String) }),
			})
		);
	});

	it('upgrades a classic pin in place and leaves an equivalent V2 card alone', async () => {
		const { context, serverState, guild, sync } = await createContext();
		const round = context.puzzlehunt.addRound('Upgrade this pin', '');
		await sync();
		const channelId = context.puzzlehunt.getRound(round.id).discord
			.indexChannelId;
		const [pin] = serverState.messages.get(channelId);
		Object.assign(pin, {
			flags: 0,
			components: [],
			embeds: [{ title: 'List of Puzzles' }],
		});
		const patch = vi.spyOn(guild.client.rest, 'patch');
		patch.mockClear();
		await resyncHunt(context, guild, channelId);
		expect(patch).toHaveBeenCalledWith(
			Routes.channelMessage(channelId, pin.id),
			expect.objectContaining({
				body: expect.objectContaining({
					embeds: [],
					flags: MessageFlags.IsComponentsV2,
				}),
			})
		);
		expect(pinnedCard(serverState, channelId)).toContain(
			'Upgrade this pin'
		);
		expect(pin.embeds).toEqual([]);
		// Generated numeric IDs and explicit defaults in the API response are not edits.
		Object.assign(pin.components[0], { id: 1, spoiler: false });
		const container = pin.components[0];
		if (container.type !== ComponentType.Container) {
			throw new Error('Expected card');
		}
		const header = container.components.find(
			(c) => c.type === ComponentType.Section
		);
		if (
			!header ||
			!('emoji' in header.accessory) ||
			!header.accessory.emoji
		) {
			throw new Error('Expected a button with the Belle emoji');
		}
		Object.assign(header.accessory.emoji, { id: null, animated: false });
		patch.mockClear();
		await resyncHunt(context, guild, channelId);
		expect(patch).not.toHaveBeenCalled();
	});
});

describe('Sync', () => {
	const createHunt = usePostgresBotHunts();
	let serverState: IServerState;
	let webPuzzlehunt: PuzzlehuntModel;

	// All assertions about this reconciled scenario are read-only.
	beforeAll(async () => {
		const { discord, documents, reconcile } = await createHunt();
		serverState = discord.serverState;
		webPuzzlehunt = await PuzzlehuntModel.load(
			documents,
			await documents.readActive(discord.getGuild().id)
		);

		const round1 = webPuzzlehunt.addRound('round 1', 'mock-round-url-1');
		webPuzzlehunt.addPuzzles(
			[
				{ name: 'puzzle 1', url: 'puzzle-1-url' },
				{ name: 'puzzle 2', url: 'puzzle-2-url' },
				{ name: 'puzzle 3', url: 'puzzle-3-url' },
			],
			round1
		);
		const puzzles = webPuzzlehunt.puzzles;
		webPuzzlehunt.solve(
			puzzles.find((puzzle) => puzzle.name === 'puzzle 1').id,
			'foo'
		);
		webPuzzlehunt.solve(
			puzzles.find((puzzle) => puzzle.name === 'puzzle 3').id,
			'bar'
		);
		const puzzle2 = puzzles.find((puzzle) => puzzle.name === 'puzzle 2');
		webPuzzlehunt.updateStatus(puzzle2, 'Working');
		webPuzzlehunt.clearStatus(puzzle2);
		const round1d1 = webPuzzlehunt.addRound(
			'round 1d1',
			'mock-round-url-1d1',
			round1
		);
		webPuzzlehunt.addRound('round 1d2', 'mock-round-url-1d2', round1);
		webPuzzlehunt.addPuzzle('puzzle 1d1d1', 'puzzle-1d1d1-url', round1d1);
		await webPuzzlehunt.flush();
		await reconcile();
		await webPuzzlehunt.refresh();
	});

	it('delivers each website add, solve, and status event in commit order', () => {
		const messages = (name: string) =>
			serverState.messages
				.get(serverState.findChannelBy('name', name).id)
				?.map(({ content }) => content);
		expect(messages('puzzle-add-solves')).toEqual([
			'New puzzle unlocked in round "round 1": "puzzle 1".',
			'New puzzle unlocked in round "round 1": "puzzle 2".',
			'New puzzle unlocked in round "round 1": "puzzle 3".',
			'puzzle 1 solved! Answer: "foo".',
			'puzzle 3 solved! Answer: "bar".',
			'New puzzle unlocked in round "round 1d1": "puzzle 1d1d1".',
		]);
		expect(messages('puzzle-updates')).toEqual([
			'Status updated for puzzle 2: "Working".',
			'Status cleared for puzzle 2.',
		]);
	});

	describe('creates appropriate channels', () => {
		it.each([
			'solved-puzzle-1',
			'puzzle-2',
			'solved-puzzle-3',
			'puzzle-1d1d1',
		])('for puzzle "%s"', (name) => {
			const channel = serverState.channels.find(
				(channel) => channel.name === name
			);

			expect(channel).toBeDefined();
			expect(channel.type).toBe(ChannelType.GuildText);
		});

		it.each(['round-1', 'round-1d1', 'round-1d2'])(
			'for puzzle index for round "%s"',
			(roundName) => {
				const channel = serverState.channels.find(
					(channel) => channel.name === `${roundName}-puzzles`
				);
				expect(channel).toBeDefined();
				expect(channel.type).toBe(ChannelType.GuildText);
			}
		);

		it.each(['round-1', 'round-1d1', 'round-1d2'])(
			'for category for round "%s"',
			(roundName) => {
				const channel = serverState.channels.find(
					(channel) => channel.name === roundName
				);
				expect(channel).toBeDefined();

				expect(channel.type).toBe(ChannelType.GuildCategory);
				// Additionally verify that child puzzles are in the right category channel.
				const roundObj = Array.from(webPuzzlehunt.rounds).find(
					(round) => round.discord?.channelId === channel.id
				);
				expect(roundObj).toBeDefined();
				for (const puzzle of roundObj.children) {
					if (puzzle.type === 'round') {
						continue;
					}
					const puzzleChannel = serverState.findChannelBy(
						'id',
						puzzle.discord?.channelId
					);
					expect(puzzleChannel.parent_id).toBe(channel.id);
				}
			}
		);
	});

	it('pins the handoff and directory cards after provisioning and solving', () => {
		const card = (channelName: string) =>
			pinnedCard(
				serverState,
				serverState.findChannelBy('name', channelName).id
			);
		expect(card('round-1d2-puzzles')).toContain('chooseChannels');
		const unsolved = card('puzzle-1d1d1');
		expect(unsolved).toContain('Open on belle-puzzles');
		expect(unsolved).toContain('mock-google-sheet-id');
		expect(unsolved).toContain('puzzleSolve:');
		const solved = card('solved-puzzle-1');
		expect(solved).toContain('foo');
		expect(solved).not.toContain('puzzleSolve:');
		const directory = card('round-1-puzzles');
		expect(directory).toContain('puzzle 1');
		expect(directory).toContain('puzzle 2');
		expect(directory).toContain('puzzle 3');
		expect(directory).toContain('foo');
		expect(directory).not.toContain('puzzle 1d1d1');
	});

	describe('updates permissions', () => {
		const compareIds = (
			a: PermissionOverwriteData,
			b: PermissionOverwriteData
		) => a.id.localeCompare(b.id);

		const viewChannel = `${PermissionsBitField.Flags.ViewChannel}`;
		const sendMessages = `${PermissionsBitField.Flags.SendMessages}`;
		const none = '0';
		const allowPermissionsForRole = (name: string) => {
			expect(serverState.roles.map((role) => role.name)).toContain(name);
			const role = serverState.roles.find((role) => role.name === name);
			return {
				id: role.id,
				type: OverwriteType.Role,
				allow: viewChannel,
				deny: none,
			};
		};

		it('on a root round category channel', () => {
			const channel = serverState.findChannelBy('name', 'round-1');
			expect(
				channel.permission_overwrites?.sort(compareIds)
			).toMatchObject(
				[
					{
						id: webPuzzlehunt.guildId,
						type: OverwriteType.Role,
						allow: none,
						deny: viewChannel,
					},
					{
						id: BELLE_USER_ID,
						type: OverwriteType.Member,
						allow: viewChannel,
						deny: none,
					},
					allowPermissionsForRole('round 1'),
					allowPermissionsForRole('All Puzzles'),
				].sort(compareIds)
			);
		});

		it('on a round index channel', () => {
			const channel = serverState.findChannelBy(
				'name',
				'round-1-puzzles'
			);

			expect(
				channel.permission_overwrites?.sort(compareIds)
			).toMatchObject(
				[
					{
						id: webPuzzlehunt.guildId,
						type: OverwriteType.Role,
						allow: none,
						deny: sendMessages,
					},
					{
						id: BELLE_USER_ID,
						type: OverwriteType.Member,
						allow: sendMessages,
						deny: none,
					},
				].sort(compareIds)
			);
		});

		it('on a non-root round category channel', () => {
			const channel = serverState.findChannelBy('name', 'round-1d1');
			expect(
				channel.permission_overwrites?.sort(compareIds)
			).toMatchObject(
				[
					{
						id: webPuzzlehunt.guildId,
						type: OverwriteType.Role,
						allow: none,
						deny: viewChannel,
					},
					{
						id: BELLE_USER_ID,
						type: OverwriteType.Member,
						allow: viewChannel,
						deny: none,
					},
					allowPermissionsForRole('round 1'),
					allowPermissionsForRole('round 1d1'),
					allowPermissionsForRole('All Puzzles'),
				].sort(compareIds)
			);
		});

		it('on a puzzle channel', () => {
			const channel = serverState.findChannelBy('name', 'puzzle-1d1d1');
			expect(
				channel.permission_overwrites?.sort(compareIds)
			).toMatchObject(
				[
					{
						id: webPuzzlehunt.guildId,
						type: OverwriteType.Role,
						allow: none,
						deny: viewChannel,
					},
					{
						id: BELLE_USER_ID,
						type: OverwriteType.Member,
						allow: viewChannel,
						deny: none,
					},
					allowPermissionsForRole('round 1'),
					allowPermissionsForRole('round 1d1'),
					allowPermissionsForRole('puzzle 1d1d1'),
					allowPermissionsForRole('All Puzzles'),
				].sort(compareIds)
			);
		});
	});

	it('removes Discord resources for every node of a deleted subtree', async () => {
		const { discord, documents, reconcile } = await createHunt();
		const model = await PuzzlehuntModel.load(
			documents,
			await documents.readActive(discord.getGuild().id)
		);
		const root = model.addRound('Root', '');
		const kept = model.addPuzzle('Kept', '', root);
		const child = model.addRound('Child', '', root);
		const removed = model.addPuzzle('Removed', '', child);
		await model.flush();
		await reconcile();
		await model.refresh();
		const associations = [
			model.getRound(child.id),
			model.getPuzzle(removed.id),
		].map((node) => node.discord);
		const keptChannelId = model.getPuzzle(kept.id).discord.channelId;
		model.delete(child);
		await model.flush();
		await reconcile();
		await model.refresh();

		expect(model.puzzles.map((puzzle) => puzzle.id)).toEqual([kept.id]);
		for (const association of associations) {
			expect(
				discord.serverState.roles.some(
					(role) => role.id === association.roleId
				)
			).toBe(false);
			expect(
				discord.serverState.channels.some(
					(channel) =>
						channel.id === association.channelId ||
						channel.id === association.indexChannelId
				)
			).toBe(false);
		}
		expect(
			discord.serverState.findChannelBy('id', keptChannelId).name
		).toBe('kept');
	});
});
