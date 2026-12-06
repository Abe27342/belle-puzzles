import { beforeEach, describe, expect, it } from 'vitest';
import type { ChannelData } from '../mockDiscord.js';
import { usePostgresBotHunts } from '../postgresBotHunt.js';

describe('update_status', () => {
	const createHunt = usePostgresBotHunts();
	let hunt: Awaited<ReturnType<typeof createHunt>>;
	let puzzleChannel: ChannelData;

	beforeEach(async () => {
		hunt = await createHunt();
		const state = hunt.discord.serverState;
		await hunt.run('/add_round name: round 1 url: mock-url');
		await hunt.run(
			'/add_puzzle name: puzzle 1 url: mock-puzzle-url',
			state.findChannelBy('name', 'round-1-puzzles')
		);
		puzzleChannel = state.findChannelBy('name', 'puzzle-1');
	});

	it('can update the status of a puzzle', async () => {
		const interaction = await hunt.run(
			'/update_status status: very stuck',
			puzzleChannel
		);
		expect(interaction.editReply).toHaveBeenCalledWith(
			'Puzzle status updated.'
		);
		const { puzzlehunt } = await hunt.getContext();
		const [puzzle] = puzzlehunt.puzzles;
		expect(puzzle.status).toBe('very stuck');
		expect(puzzle.lastStatusUpdate).toBeTypeOf('number');
	});

	it('can clear the status of a puzzle', async () => {
		await hunt.run('/update_status status: very stuck', puzzleChannel);
		await hunt.run('/update_status', puzzleChannel);
		const { puzzlehunt } = await hunt.getContext();
		const [puzzle] = puzzlehunt.puzzles;
		expect(puzzle.status).toBeUndefined();

		const state = hunt.discord.serverState;
		const updateMessages = state.messages
			.get(state.findChannelBy('name', 'puzzle-updates').id)
			.map((message) => message.content)
			.filter((content) => content.includes('puzzle 1'));
		expect(updateMessages).toEqual([
			'Status updated for puzzle 1: "very stuck".',
			'Status cleared for puzzle 1.',
		]);
	});

	it('gives a reasonable error when run from a non-puzzle channel', async () => {
		const interaction = await hunt.run(
			'/update_status status: very stuck',
			hunt.discord.serverState.findChannelBy('name', 'belle-bot-admin')
		);
		expect(interaction.editReply).toHaveBeenCalledWith(
			'No puzzle is associated with this channel!'
		);
	});
});
