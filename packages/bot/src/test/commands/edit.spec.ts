import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageFlags } from 'discord.js';
import type { ChannelData } from '../mockDiscord.js';
import { usePostgresBotHunts } from '../postgresBotHunt.js';
import { puzzleInputs, runCommand } from '../testUtils.js';

describe('edit', () => {
	const createHunt = usePostgresBotHunts();
	let hunt: Awaited<ReturnType<typeof createHunt>>;
	let puzzleChannel: ChannelData;
	let roundIndex: ChannelData;

	beforeEach(async () => {
		hunt = await createHunt();
		const state = hunt.discord.serverState;
		await hunt.run('/add_round name: round 1 url: mock-url');
		roundIndex = state.findChannelBy('name', 'round-1-puzzles');
		await hunt.run(
			'/add_puzzle name: puzzle 1 url: mock-puzzle-url',
			roundIndex
		);
		puzzleChannel = state.findChannelBy('name', 'puzzle-1');
	});

	describe('supports editing name', () => {
		it('of a puzzle', async () => {
			const interaction = await hunt.run(
				'/edit name new_name: new name',
				puzzleChannel
			);
			expect(interaction.editReply).toHaveBeenCalledWith('Updated.');
			const { puzzlehunt } = await hunt.getContext();
			const [puzzle] = puzzlehunt.puzzles;
			expect(puzzle.name).toBe('new name');
		});

		it('of a round', async () => {
			const interaction = await hunt.run(
				'/edit name new_name: new name',
				roundIndex
			);
			expect(interaction.editReply).toHaveBeenCalledWith('Updated.');
			const { puzzlehunt } = await hunt.getContext();
			const [round] = puzzlehunt.rounds;
			expect(round.name).toBe('new name');
		});
	});

	describe('supports editing URL', () => {
		it('of a puzzle', async () => {
			const interaction = await hunt.run(
				'/edit url new_url: https://google.com',
				puzzleChannel
			);
			expect(interaction.editReply).toHaveBeenCalledWith('Updated.');
			const { puzzlehunt } = await hunt.getContext();
			const [puzzle] = puzzlehunt.puzzles;
			expect(puzzle.url).toBe('https://google.com');
		});

		it('of a round', async () => {
			const interaction = await hunt.run(
				'/edit url new_url: https://google.com',
				roundIndex
			);
			expect(interaction.editReply).toHaveBeenCalledWith('Updated.');
			const { puzzlehunt } = await hunt.getContext();
			const [round] = puzzlehunt.rounds;
			expect(round.url).toBe('https://google.com');
		});
	});

	describe('supports editing sheet ID', () => {
		it('of a puzzle', async () => {
			const interaction = await hunt.run(
				'/edit sheet_id new_sheet_id: mock-sheet-id-2',
				puzzleChannel
			);
			expect(interaction.editReply).toHaveBeenCalledWith('Updated.');
			const { puzzlehunt } = await hunt.getContext();
			const [puzzle] = puzzlehunt.puzzles;
			expect(puzzle.sheetId).toBe('mock-sheet-id-2');
		});
	});

	describe('supports editing parent', () => {
		function move(source: ChannelData, options = '') {
			return runCommand(
				`/edit parent ${options}`,
				hunt.client,
				hunt.discord,
				source
			);
		}

		function channel(name: string) {
			return hunt.discord.serverState.findChannelBy('name', name);
		}

		function parent(destination: ChannelData) {
			return `parent_round: <#${destination.id}>`;
		}

		it('moves a puzzle via category, no-ops its current parent, and rejects overflow', async () => {
			await hunt.run('/add_round name: Destination url: mock-url');
			await hunt.run(
				'/add_puzzle name: Second url: mock-url',
				roundIndex
			);
			const { puzzlehunt } = await hunt.getContext();
			const destination = [...puzzlehunt.rounds].find(
				(r) => r.name === 'Destination'
			);
			const [puzzle, second] = puzzlehunt.puzzles;
			puzzlehunt.addPuzzles(puzzleInputs(44), destination);
			await puzzlehunt.flush();

			const target = parent(channel('destination'));
			const change = vi.spyOn(puzzlehunt, 'move');
			expect(
				(await move(puzzleChannel, target)).editReply
			).toHaveBeenCalledWith('Updated.');
			expect(puzzlehunt.getPuzzle(puzzle.id).parentId).toBe(
				destination.id
			);
			expect(
				(await move(puzzleChannel, target)).editReply
			).toHaveBeenCalledWith('Already in that round.');
			const rejected = await move(channel('second'), target);
			expect(rejected.editReply).toHaveBeenCalledWith(
				expect.stringMatching(/46.*Destination.*45/)
			);
			expect(puzzlehunt.getPuzzle(second.id).parentId).toBe(
				second.parentId
			);
			expect(change).toHaveBeenCalledTimes(1);
		});

		it('moves a large round via index into a full round and back to the top level', async () => {
			await hunt.run('/add_round name: Destination url: mock-url');
			const { puzzlehunt } = await hunt.getContext();
			const [round, destination] = puzzlehunt.rounds;
			puzzlehunt.addPuzzles(puzzleInputs(45), round);
			puzzlehunt.addPuzzles(puzzleInputs(45), destination);
			await puzzlehunt.flush();

			const change = vi.spyOn(puzzlehunt, 'move');
			const target = parent(channel('destination-puzzles'));
			expect(
				(await move(roundIndex, target)).editReply
			).toHaveBeenCalledWith('Updated.');
			expect(puzzlehunt.getRound(round.id).parentId).toBe(destination.id);
			expect(
				(await move(roundIndex, 'top_level: true')).editReply
			).toHaveBeenCalledWith('Updated.');
			expect(puzzlehunt.getRound(round.id).parentId).toBeUndefined();
			expect(
				(await move(roundIndex, 'top_level: true')).editReply
			).toHaveBeenCalledWith('Already at the top level.');
			expect(change).toHaveBeenCalledTimes(2);
		});

		it('rejects missing or conflicting destinations, invalid channels, and top-level puzzles', async () => {
			const { puzzlehunt } = await hunt.getContext();
			const change = vi.spyOn(puzzlehunt, 'move');
			const admin = channel('belle-bot-admin');
			for (const [source, options, message] of [
				[roundIndex, '', /either parent_round or top_level:true/],
				[
					roundIndex,
					'top_level: false',
					/either parent_round or top_level:true/,
				],
				[
					roundIndex,
					`${parent(roundIndex)} top_level: true`,
					/not both/,
				],
				[puzzleChannel, 'top_level: true', /Only rounds/],
				[
					roundIndex,
					parent(puzzleChannel),
					/round category or index channel in the active hunt/,
				],
				[
					roundIndex,
					parent(admin),
					/round category or index channel in the active hunt/,
				],
				[
					admin,
					parent(roundIndex),
					/must be run from a puzzle or round channel/,
				],
			] as const) {
				const rejected = await move(source, options);
				expect(rejected.deferReply).toHaveBeenCalledWith({
					flags: MessageFlags.Ephemeral,
				});
				expect(rejected.editReply).toHaveBeenCalledWith(
					expect.stringMatching(message)
				);
			}
			expect(change).not.toHaveBeenCalled();
		});

		it('rejects a round as its own parent or as a child of a deep descendant', async () => {
			await hunt.run('/add_round name: Child url: mock-url', roundIndex);
			await hunt.run(
				'/add_round name: Grandchild url: mock-url',
				channel('child-puzzles')
			);
			const { puzzlehunt } = await hunt.getContext();
			const change = vi.spyOn(puzzlehunt, 'move');
			for (const target of [roundIndex, channel('grandchild-puzzles')]) {
				expect(
					(await move(roundIndex, parent(target))).editReply
				).toHaveBeenCalledWith(
					expect.stringMatching(/itself or one of its descendants/)
				);
			}
			expect(change).not.toHaveBeenCalled();
		});
	});
});
