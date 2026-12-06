import { beforeEach, describe, expect, it } from 'vitest';
import type { ChannelData } from '../mockDiscord.js';
import { usePostgresBotHunts } from '../postgresBotHunt.js';

describe('solve', () => {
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

	it('can solve an unsolved puzzle', async () => {
		const interaction = await hunt.run(
			'/solve answer: FOOBAR',
			puzzleChannel
		);
		expect(interaction.editReply).toHaveBeenCalledWith(
			'Puzzle solved with "FOOBAR".'
		);
		const { puzzlehunt } = await hunt.getContext();
		const puzzles = Array.from(puzzlehunt.puzzles);
		expect(puzzles).toHaveLength(1);
		expect(puzzles[0].answer).toBe('FOOBAR');
	});

	it('can re-solve an existing puzzle', async () => {
		await hunt.run('/solve answer: FOOBAR', puzzleChannel);
		await hunt.run('/solve answer: FOOBAR2', puzzleChannel);
		const { puzzlehunt } = await hunt.getContext();
		const puzzles = Array.from(puzzlehunt.puzzles);
		expect(puzzles).toHaveLength(1);
		expect(puzzles[0].answer).toBe('FOOBAR2');
	});

	it('gives a reasonable error when run from a non-puzzle channel', async () => {
		const interaction = await hunt.run(
			'/solve answer: FOOBAR',
			hunt.discord.serverState.findChannelBy('name', 'belle-bot-admin')
		);
		expect(interaction.editReply).toHaveBeenCalledWith(
			'No puzzle is associated with this channel!'
		);
	});
});
