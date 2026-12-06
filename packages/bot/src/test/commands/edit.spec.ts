import { beforeEach, describe, expect, it } from 'vitest';
import type { ChannelData } from '../mockDiscord.js';
import { usePostgresBotHunts } from '../postgresBotHunt.js';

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
});
