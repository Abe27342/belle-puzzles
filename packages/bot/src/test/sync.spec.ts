import { describe, it, beforeAll, expect, vi } from 'vitest';
import { ChannelType, OverwriteType, PermissionsBitField } from 'discord.js';
import type { IServerState, PermissionOverwriteData } from './mockDiscord.js';
import { usePostgresBotHunts } from './postgresBotHunt.js';
import type { Puzzle, Round } from '@belle-puzzles/puzzlehunt-model';
import { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import { BELLE_USER_ID } from '../utils/index.js';
import { resync } from '../commands/resync.js';
import {
	calculateChangeWork,
	executeChangeWork,
	makeViewChangeHandler,
} from '../sync/viewChangeHandler.js';
import {
	provisionDiscordResources,
	resyncHunt,
	type DiscordProvisioningOptions,
} from '../sync/sync.js';
import { createGoogleSheet } from '../integrations/google.js';
vi.mock('../integrations/google.js');

describe('Resource provisioning', () => {
	const createHunt = usePostgresBotHunts();

	async function createContext() {
		const { discord, documents, integrations, getContext } =
			await createHunt();
		const guild = discord.getGuild();
		const scope = await documents.readActive(guild.id);
		const puzzlehunt = await PuzzlehuntModel.load(
			documents,
			scope,
			integrations
		);
		const context = { ...(await getContext()), puzzlehunt };

		// Exercise the helpers alone: complete the same durable jobs the worker
		// would own, without letting a worker pass repair the state under test.
		const jobId = async (nodeId: string, target: 'discord' | 'google') => {
			await puzzlehunt.flush();
			const job = (await integrations.dueJobs(scope)).find(
				(job) => job.nodeId === nodeId && job.target === target
			);
			if (!job) throw new Error(`Missing ${target} job for ${nodeId}`);
			return job.id;
		};
		const provisioning = {
			async discord(node: Round | Puzzle) {
				const current = () =>
					node.type === 'round'
						? puzzlehunt.getRound(node.id)
						: puzzlehunt.getPuzzle(node.id);
				const before = current().discord;
				const association = await provisionDiscordResources(
					context,
					guild,
					node
				);
				expect(current().discord).toEqual(before);
				const id = await jobId(node.id, 'discord');
				if (node.type === 'puzzle')
					puzzlehunt.augmentWithDiscord(node, association, id);
				else if ('indexChannel' in association)
					puzzlehunt.augmentWithDiscord(node, association, id);
				else throw new Error('Expected a round index channel');
				await puzzlehunt.flush();
			},
			async googleSheet(node: Puzzle) {
				const id = await jobId(node.id, 'google');
				const sheetId = await createGoogleSheet(
					node.name,
					context.googleFolderId
				);
				expect(puzzlehunt.getPuzzle(node.id).sheetId).toBeUndefined();
				puzzlehunt.augmentWithGoogleSheet(node, sheetId, id);
				await puzzlehunt.flush();
			},
		};
		return {
			context,
			guild,
			discord,
			serverState: discord.serverState,
			provisioning,
			async provisionAndSync() {
				for (const round of puzzlehunt.rounds)
					if (!round.discord) await provisioning.discord(round);
				for (const puzzle of puzzlehunt.puzzles) {
					if (!puzzle.discord) await provisioning.discord(puzzle);
					if (!puzzle.sheetId) await provisioning.googleSheet(puzzle);
				}
				await resyncHunt(context, guild);
			},
		};
	}

	it('uses the open model for Fluid resync without provisioning its unassociated nodes', async () => {
		const { context, discord, guild, provisioning } = await createContext();
		const round = context.puzzlehunt.addRound('Round', '');
		await provisioning.discord(round);
		const pending = context.puzzlehunt.addPuzzle('Pending', '', round);
		await context.puzzlehunt.flush();
		const channels = vi.spyOn(guild.channels, 'create');
		const roles = vi.spyOn(guild.roles, 'create');
		const interaction = discord.createCommandInteraction({
			id: 'resync',
			name: 'resync',
		});
		await resync.execute(
			{
				...context,
				address: { backend: 'fluid', fluidFileId: 'legacy' },
			},
			interaction
		);
		expect(interaction.editReply).toHaveBeenLastCalledWith(
			'Resynced all associated channels in the active hunt.'
		);
		expect(channels).not.toHaveBeenCalled();
		expect(roles).not.toHaveBeenCalled();
		expect(context.puzzlehunt.getPuzzle(pending.id)).not.toHaveProperty(
			'sheetId'
		);
		const index = context.puzzlehunt.getRound(round.id).discord
			.indexChannelId;
		expect(
			discord.serverState.messages
				.get(index)
				.some((message) => message.pinned)
		).toBe(true);
	});

	it('calculates removal, parent, and descendant work without performing it', async () => {
		const { context, guild, serverState, provisionAndSync } = await createContext();
		const { puzzlehunt } = context;
		const first = puzzlehunt.addRound('First', '');
		const second = puzzlehunt.addRound('Second', '');
		await provisionAndSync();
		const moved = puzzlehunt.addRound('Moved', '', first);
		const descendant = puzzlehunt.addPuzzle('Descendant', '', moved);
		const removed = puzzlehunt.addPuzzle('Removed', '', first);
		await provisionAndSync();
		const before = puzzlehunt.view;
		puzzlehunt.move(moved, second);
		puzzlehunt.delete(removed);
		await puzzlehunt.flush();
		const after = puzzlehunt.view;
		const removedSnapshot = before.puzzles.find(
			(node) => node.id === removed.id
		);
		const channelsBefore = [...serverState.channels];

		const work = calculateChangeWork({
			before,
			after,
			changes: [
				{
					type: 'node-changed',
					before: before.rounds.find((node) => node.id === moved.id),
					after: after.rounds.find((node) => node.id === moved.id),
				},
				{ type: 'node-removed', node: removedSnapshot },
			],
		});

		expect(work.removedNodes).toEqual([removedSnapshot]);
		expect(work.channelsToSync.map((node) => node.id)).toEqual([
			moved.id,
			first.id,
			second.id,
		]);
		expect(work.rolesToSync.map((node) => node.id)).toEqual([
			moved.id,
			descendant.id,
		]);
		expect(work.addedRounds).toEqual([]);
		expect(work.addedPuzzles).toEqual([]);
		expect(serverState.channels).toEqual(channelsBefore);
		expect(puzzlehunt.view).toEqual(after);

		await executeChangeWork(context, guild, work);
		expect(
			serverState.channels.some(
				(channel) => channel.id === removedSnapshot.discord.channelId
			)
		).toBe(false);
		expect(
			serverState.roles.some(
				(role) => role.id === removedSnapshot.discord.roleId
			)
		).toBe(false);
	});

	it(
		'allows caller-owned association persistence during a change batch',
		async () => {
			const {
				context,
				guild,
				serverState,
				provisioning: persist,
			} = await createContext();
			const { puzzlehunt } = context;
			const before = puzzlehunt.view;
			const round = puzzlehunt.addRound('Round', '');
			const puzzle = puzzlehunt.addPuzzle('Puzzle', '', round);
			const after = puzzlehunt.view;
			const persisted: string[] = [];
			const provisioning = {
				discord: vi.fn(async (node: Puzzle | Round) => {
					if (node.type === 'puzzle')
						expect(persisted).toContain(round.id);
					await persist.discord(node);
					persisted.push(node.id);
				}),
				googleSheet: vi.fn(persist.googleSheet),
			};

			await executeChangeWork(
				context,
				guild,
				calculateChangeWork({
					before,
					after,
					changes: [...after.rounds, ...after.puzzles].map(
						(node) => ({ type: 'node-added', node })
					),
				}),
				provisioning
			);

			expect(provisioning.discord).toHaveBeenCalledTimes(2);
			expect(provisioning.googleSheet).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({ id: puzzle.id })
			);
			const currentPuzzle = puzzlehunt.getPuzzle(puzzle.id);
			const currentRound = puzzlehunt.getRound(round.id);
			expect(
				serverState.findChannelBy('id', currentPuzzle.discord.channelId)
					.parent_id
			).toBe(currentRound.discord.channelId);
			expect(currentPuzzle.sheetId).toBe('mock-google-sheet-id');
			expect(
				serverState.messages.get(
					puzzlehunt.loggingChannelIds.puzzleAdd
				) ?? []
			).toEqual([]);

			puzzlehunt.changeName(puzzle, 'Renamed');
			puzzlehunt.updateStatus(puzzle, 'Working');
			await puzzlehunt.flush();
			await resyncHunt(context, guild);
			expect(provisioning.discord).toHaveBeenCalledTimes(2);
			expect(provisioning.googleSheet).toHaveBeenCalledTimes(1);
			expect(
				serverState.findChannelBy('id', currentPuzzle.discord.channelId)
					.name
			).toBe('renamed');
			expect(
				serverState.messages.get(currentRound.discord.indexChannelId)[0]
					.embeds[0].description
			).toContain('**Renamed**');
		}
	);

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

	it(
		'provisions rounds concurrently before puzzles in a change batch without modifying the captured view',
		async () => {
			const { context, guild, serverState, provisioning } =
				await createContext();
			const { puzzlehunt } = context;
			const root = puzzlehunt.addRound('Root', '');
			await provisioning.discord(root);
			const before = puzzlehunt.view;
			const first = puzzlehunt.addRound('First', '', root);
			const second = puzzlehunt.addRound('Second', '', root);
			puzzlehunt.addPuzzle('First puzzle', '', first);
			puzzlehunt.addPuzzle('Second puzzle', '', second);
			await puzzlehunt.flush();
			const after = puzzlehunt.view;
			const saved = JSON.stringify(after);

			const createRole = guild.roles.create.bind(guild.roles);
			const createRoleSpy = vi.spyOn(guild.roles, 'create');
			createRoleSpy.mockImplementationOnce(async (options) => {
				await Promise.resolve();
				expect(createRoleSpy).toHaveBeenNthCalledWith(
					2,
					expect.objectContaining({ name: 'Second' })
				);
				return createRole(options);
			});
			try {
				await executeChangeWork(
					context,
					guild,
					calculateChangeWork({
						before,
						after,
						changes: [
							...after.rounds.slice(1),
							...after.puzzles,
						].map((node) => ({
							type: 'node-added',
							node,
						})),
					}),
					provisioning
				);
			} finally {
				createRoleSpy.mockRestore();
			}

			const current = puzzlehunt.view;
			const rootAssociation = current.rounds[0].discord;
			for (const puzzle of current.puzzles) {
				const parentAssociation = current.rounds.find(
					(round) => round.id === puzzle.parentId
				).discord;
				const puzzleChannel = serverState.findChannelBy(
					'id',
					puzzle.discord.channelId
				);
				expect(puzzleChannel.parent_id).toBe(
					parentAssociation.channelId
				);
				expect(
					puzzleChannel.permission_overwrites.map(
						(overwrite) => overwrite.id
					)
				).toEqual(
					expect.arrayContaining([
						rootAssociation.roleId,
						parentAssociation.roleId,
					])
				);
				expect(puzzle.sheetId).toBe('mock-google-sheet-id');
			}
			expect(JSON.stringify(after)).toBe(saved);
		}
	);

	it('uses current parent associations when an added-puzzle event contains older ones', async () => {
		const { context, guild, serverState, provisioning } =
			await createContext();
		const { puzzlehunt } = context;
		const root = puzzlehunt.addRound('Root', '');
		await provisioning.discord(root);
		const before = puzzlehunt.view;
		puzzlehunt.addPuzzle('Puzzle', '', root);
		const after = puzzlehunt.view;
		const saved = JSON.stringify(after);
		const oldAssociation = after.rounds[0].discord;
		// A later edit queues new association work against the current round.
		puzzlehunt.changeName(root, 'Renamed root');
		await provisioning.discord(puzzlehunt.getRound(root.id));
		const currentAssociation = puzzlehunt.view.rounds[0].discord;
		expect(currentAssociation.channelId).not.toBe(oldAssociation.channelId);

		await executeChangeWork(
			context,
			guild,
			calculateChangeWork({
				before,
				after,
				changes: [{ type: 'node-added', node: after.puzzles[0] }],
			}),
			provisioning
		);

		const puzzle = puzzlehunt.view.puzzles[0];
		const channel = serverState.findChannelBy(
			'id',
			puzzle.discord.channelId
		);
		expect(channel.parent_id).toBe(currentAssociation.channelId);
		const permissionRoles = channel.permission_overwrites.map(
			(overwrite) => overwrite.id
		);
		expect(permissionRoles).toContain(currentAssociation.roleId);
		expect(permissionRoles).not.toContain(oldAssociation.roleId);
		expect(JSON.stringify(after)).toBe(saved);
	});

	it('uses current ancestor roles when a queued change batch contains older associations', async () => {
		const { context, guild, serverState, provisioning } =
			await createContext();
		const { puzzlehunt } = context;
		const root = puzzlehunt.addRound('Root', '');
		await provisioning.discord(root);
		const puzzle = puzzlehunt.addPuzzle('Puzzle', '', root);
		await provisioning.discord(puzzle);
		const before = puzzlehunt.view;
		puzzlehunt.changeName(root, 'Event root');
		await provisioning.discord(puzzlehunt.getRound(root.id));
		const after = puzzlehunt.view;
		const saved = JSON.stringify(after);
		puzzlehunt.changeName(root, 'Current root');
		await provisioning.discord(puzzlehunt.getRound(root.id));
		const currentAssociation = puzzlehunt.view.rounds[0].discord;

		await makeViewChangeHandler(
			context,
			() => guild
		)({
			before,
			after,
			changes: [
				{
					type: 'node-changed',
					before: before.rounds[0],
					after: after.rounds[0],
				},
			],
		});

		const channel = serverState.findChannelBy(
			'id',
			after.puzzles[0].discord.channelId
		);
		const permissionRoles = channel.permission_overwrites.map(
			(overwrite) => overwrite.id
		);
		expect(permissionRoles).toContain(currentAssociation.roleId);
		expect(permissionRoles).not.toContain(after.rounds[0].discord.roleId);
		expect(JSON.stringify(after)).toBe(saved);
	});

	it('uses current names, children, and parent links when synchronizing a queued change batch', async () => {
		const { context, guild, serverState, provisioning, provisionAndSync } =
			await createContext();
		const { puzzlehunt } = context;
		const root = puzzlehunt.addRound('Root', '');
		await provisioning.discord(root);
		const round = puzzlehunt.addRound('Round', '', root);
		const puzzle = puzzlehunt.addPuzzle('Puzzle', '', round);
		await provisionAndSync();
		const before = puzzlehunt.view;
		puzzlehunt.changeName(round, 'Event round');
		puzzlehunt.changeName(puzzle, 'Event puzzle');
		const after = puzzlehunt.view;
		const saved = JSON.stringify(after);
		puzzlehunt.changeName(round, 'Current round');
		puzzlehunt.changeName(puzzle, 'Current puzzle');
		puzzlehunt.updateStatus(puzzle, 'Working');
		const newerPuzzle = puzzlehunt.addPuzzle('New puzzle', '', round);
		await provisioning.discord(newerPuzzle);
		puzzlehunt.changeName(root, 'Current root');
		await provisioning.discord(puzzlehunt.getRound(root.id));

		await makeViewChangeHandler(
			context,
			() => guild
		)({
			before,
			after,
			changes: [
				{
					type: 'node-changed',
					before: before.rounds[1],
					after: after.rounds[1],
				},
				{
					type: 'node-changed',
					before: before.puzzles[0],
					after: after.puzzles[0],
				},
			],
		});

		const currentRound = puzzlehunt.getRound(round.id);
		const currentPuzzle = puzzlehunt.getPuzzle(puzzle.id);
		const currentRoot = puzzlehunt.getRound(root.id);
		expect(
			serverState.findChannelBy('id', currentRound.discord.channelId).name
		).toBe('current-round');
		const roundEmbed = serverState.messages.get(
			currentRound.discord.indexChannelId
		)[0].embeds[0];
		expect(roundEmbed.description).toContain('**Current puzzle**');
		expect(roundEmbed.description).toContain('**New puzzle**');
		expect(roundEmbed.description).not.toContain('Event puzzle');
		expect(roundEmbed.fields).toContainEqual({
			name: 'Parent Round',
			value: channelRef(currentRoot.discord.indexChannelId),
		});
		const puzzleEmbed = serverState.messages.get(
			currentPuzzle.discord.channelId
		)[0].embeds[0];
		expect(puzzleEmbed.title).toBe('Current puzzle');
		expect(puzzleEmbed.fields).toContainEqual({
			name: 'Status',
			value: 'Working',
			inline: true,
		});
		expect(JSON.stringify(after)).toBe(saved);
	});

	it('updates both parent indexes and permissions for equal-count exchanges', async () => {
		const { context, guild, serverState, provisionAndSync } = await createContext();
		const { puzzlehunt } = context;
		const firstRound = puzzlehunt.addRound('First round', '');
		const secondRound = puzzlehunt.addRound('Second round', '');
		const first = puzzlehunt.addPuzzle('First puzzle', '', firstRound);
		const second = puzzlehunt.addPuzzle('Second puzzle', '', secondRound);
		await provisionAndSync();
		const before = puzzlehunt.view;
		puzzlehunt.move(first, secondRound);
		puzzlehunt.move(second, firstRound);
		await puzzlehunt.flush();
		const after = puzzlehunt.view;
		expect(after.rounds.map((round) => round.children.length)).toEqual(
			before.rounds.map((round) => round.children.length)
		);

		await makeViewChangeHandler(
			context,
			() => guild
		)({
			before,
			after,
			changes: before.puzzles.map((node) => ({
				type: 'node-changed',
				before: node,
				after: after.puzzles.find((puzzle) => puzzle.id === node.id),
			})),
		});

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
			const parentEmbed = serverState.messages.get(
				parent.discord.indexChannelId
			)[0].embeds[0];
			expect(parentEmbed.description).toContain(`**${puzzle.name}**`);
			const oldParentEmbed = serverState.messages.get(
				oldParent.discord.indexChannelId
			)[0].embeds[0];
			expect(oldParentEmbed.description).not.toContain(
				`**${puzzle.name}**`
			);
		}
	});

	it('updates moved rounds and all descendant permissions using current ancestry', async () => {
		const { context, guild, serverState, provisionAndSync } = await createContext();
		const { puzzlehunt } = context;
		const root = puzzlehunt.addRound('Root', '');
		const destination = puzzlehunt.addRound('Destination', '');
		await provisionAndSync();
		const moved = puzzlehunt.addRound('Moved', '', root);
		const puzzle = puzzlehunt.addPuzzle('Puzzle', '', moved);
		await provisionAndSync();
		const before = puzzlehunt.view;
		puzzlehunt.move(moved, destination);
		await puzzlehunt.flush();
		const after = puzzlehunt.view;

		await makeViewChangeHandler(
			context,
			() => guild
		)({
			before,
			after,
			changes: [
				{
					type: 'node-changed',
					before: before.rounds.find(
						(round) => round.name === 'Moved'
					),
					after: after.rounds.find((round) => round.name === 'Moved'),
				},
			],
		});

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
		expect(
			serverState.messages.get(currentMoved.discord.indexChannelId)[0]
				.embeds[0].fields
		).toContainEqual({
			name: 'Parent Round',
			value: channelRef(currentDestination.discord.indexChannelId),
		});
	});
});

const channelRef = (id: string | number): string => `<#${id}>`;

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

	// Assert that embeds for the above scenario are all in a reasonable state after executing
	// all synchronization.
	describe('updates embeds', () => {
		function workspaceLink(name: string) {
			const puzzle = Array.from(webPuzzlehunt.puzzles).find(
				(p) => p.name === name
			);
			return `[Open sheet in Belle](https://belle-puzzles.com/hunt/${webPuzzlehunt.guildId}/puzzle/${puzzle.id})`;
		}
		it('on round add', () => {
			const round1d2Channel = serverState.findChannelBy(
				'name',
				'round-1d2-puzzles'
			);
			const messages = serverState.messages.get(round1d2Channel.id);
			expect(messages.length).toBe(1);
			expect(messages[0].content).toBeUndefined();
			expect(messages[0].embeds).toMatchObject([
				{
					description:
						'You may select which puzzle channels to join using the drop-down menu below.\n',
					title: 'List of Puzzles',
				},
			]);
		});

		describe('on puzzle add', () => {
			it('for the puzzle channel', () => {
				const puzzleChannel = serverState.findChannelBy(
					'name',
					'puzzle-1d1d1'
				);
				const messages = serverState.messages.get(puzzleChannel.id);
				expect(messages.length).toBe(1);
				expect(messages[0].content).toBeUndefined();
				expect(messages[0].embeds).toMatchObject([
					{
						title: 'puzzle 1d1d1',
						fields: [
							{
								name: 'Puzzle Page',
								value: '[Link](puzzle-1d1d1-url)',
							},
							{
								name: 'Belle',
								value: workspaceLink('puzzle 1d1d1'),
							},
							{
								name: 'Spreadsheet',
								value: '[Link](https://docs.google.com/spreadsheets/d/mock-google-sheet-id)',
								inline: true,
							},
						],
					},
				]);
			});

			it('for the round channel', () => {
				const round1d2Channel = serverState.findChannelBy(
					'name',
					'round-1d1-puzzles'
				);
				const messages = serverState.messages.get(round1d2Channel.id);
				expect(messages.length).toBe(1);
				expect(messages[0].content).toBeUndefined();
				expect(messages[0].embeds).toMatchObject([
					{
						description: `You may select which puzzle channels to join using the drop-down menu below.

**puzzle 1d1d1** | [Puzzle Link](puzzle-1d1d1-url) | [Spreadsheet](https://docs.google.com/spreadsheets/d/mock-google-sheet-id) | ${channelRef(
							serverState.findChannelBy('name', 'puzzle-1d1d1').id
						)}`,
						title: 'List of Puzzles',
						fields: [
							{
								name: 'Parent Round',
								value: channelRef(
									serverState.findChannelBy(
										'name',
										'round-1-puzzles'
									).id
								),
							},
						],
					},
				]);
			});
		});

		it('on puzzle solve', () => {
			const puzzleChannel = serverState.findChannelBy(
				'name',
				'solved-puzzle-1'
			);
			const messages = serverState.messages.get(puzzleChannel.id);
			expect(messages.length).toBe(1);
			expect(messages[0].content).toBeUndefined();
			expect(messages[0].embeds).toMatchObject([
				{
					title: 'puzzle 1',
					fields: [
						{
							name: 'Puzzle Page',
							value: '[Link](puzzle-1-url)',
						},
						{ name: 'Belle', value: workspaceLink('puzzle 1') },
						{
							name: 'Spreadsheet',
							value: '[Link](https://docs.google.com/spreadsheets/d/mock-google-sheet-id)',
							inline: true,
						},
						{
							name: 'Answer',
							value: 'foo',
							inline: true,
						},
					],
				},
			]);
		});

		it('with several puzzles in the root round', () => {
			const round1Channel = serverState.findChannelBy(
				'name',
				'round-1-puzzles'
			);
			const messages = serverState.messages.get(round1Channel.id);
			expect(messages.length).toBe(1);
			expect(messages[0].content).toBeUndefined();
			expect(messages[0].embeds).toMatchObject([
				{
					description: `You may select which puzzle channels to join using the drop-down menu below.

**puzzle 1** | [Puzzle Link](puzzle-1-url) | [Spreadsheet](https://docs.google.com/spreadsheets/d/mock-google-sheet-id) | ${channelRef(
						serverState.findChannelBy('name', 'solved-puzzle-1').id
					)} | SOLVED: foo
**puzzle 2** | [Puzzle Link](puzzle-2-url) | [Spreadsheet](https://docs.google.com/spreadsheets/d/mock-google-sheet-id) | ${channelRef(
						serverState.findChannelBy('name', 'puzzle-2').id
					)}
**puzzle 3** | [Puzzle Link](puzzle-3-url) | [Spreadsheet](https://docs.google.com/spreadsheets/d/mock-google-sheet-id) | ${channelRef(
						serverState.findChannelBy('name', 'solved-puzzle-3').id
					)} | SOLVED: bar`,
					title: 'List of Puzzles',
				},
			]);
		});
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
