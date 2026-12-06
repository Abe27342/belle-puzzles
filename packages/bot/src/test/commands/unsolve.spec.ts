import { beforeEach, describe, expect, it } from 'vitest';
import type { ChannelData } from '../mockDiscord.js';
import { usePostgresBotHunts } from '../postgresBotHunt.js';

describe('unsolve', () => {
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
		await hunt.run('/solve answer: FOOBAR', puzzleChannel);
	});

	it('can unsolve a puzzle', async () => {
		const interaction = await hunt.run('/unsolve', puzzleChannel);
		expect(interaction.editReply).toHaveBeenCalledWith('Success!');
		const { puzzlehunt } = await hunt.getContext();
		const puzzles = Array.from(puzzlehunt.puzzles);
		expect(puzzles).toHaveLength(1);
		expect(puzzles[0].answer).toBeUndefined();
	});

	it('gives a reasonable error when run from a non-puzzle channel', async () => {
		const interaction = await hunt.run(
			'/unsolve',
			hunt.discord.serverState.findChannelBy('name', 'belle-bot-admin')
		);
		expect(interaction.editReply).toHaveBeenCalledWith(
			'No puzzle is associated with this channel!'
		);
	});
});
