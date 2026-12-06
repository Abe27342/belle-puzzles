import { beforeEach, describe, expect, it } from 'vitest';
import type { ChannelData } from '../mockDiscord.js';
import { usePostgresBotHunts } from '../postgresBotHunt.js';

describe('add_puzzle', () => {
	const createHunt = usePostgresBotHunts();
	let hunt: Awaited<ReturnType<typeof createHunt>>;
	let roundIndex: ChannelData;

	beforeEach(async () => {
		hunt = await createHunt();
		await hunt.run('/add_round name: round 1 url: mock-url');
		roundIndex = hunt.discord.serverState.findChannelBy(
			'name',
			'round-1-puzzles'
		);
	});

	function addFirstPuzzle() {
		return hunt.run(
			`/add_puzzle name: puzzle 1 url: mock-puzzle-url parent_round: <#${roundIndex.id}>`
		);
	}

	function expectPuzzleResources(name: string, slug: string) {
		const { channels, roles } = hunt.discord.serverState;
		expect(
			channels
				.map((channel) => channel.name)
				.filter((name) => name.startsWith(slug))
		).toEqual([slug]);
		expect(roles.map((role) => role.name)).toContain(name);
	}

	it('creates a puzzle when given an explicit parent round', async () => {
		const interaction = await addFirstPuzzle();
		expect(interaction.editReply).toHaveBeenCalledWith(
			'Puzzle "puzzle 1" added.'
		);
		expectPuzzleResources('puzzle 1', 'puzzle-1');
		const { puzzlehunt } = await hunt.getContext();
		const puzzles = Array.from(puzzlehunt.puzzles);
		expect(puzzles).toHaveLength(1);
		expect(puzzlehunt.getRound(puzzles[0].parentId).name).toBe('round 1');
	});

	it('creates a sibling when run from a puzzle channel', async () => {
		await addFirstPuzzle();
		const state = hunt.discord.serverState;
		const interaction = await hunt.run(
			'/add_puzzle name: puzzle 2 url: mock-puzzle-url-2',
			state.findChannelBy('name', 'puzzle-1')
		);
		expect(interaction.editReply).toHaveBeenCalledWith(
			'Puzzle "puzzle 2" added.'
		);
		expectPuzzleResources('puzzle 2', 'puzzle-2');
		const { puzzlehunt } = await hunt.getContext();
		const puzzles = Array.from(puzzlehunt.puzzles);
		expect(puzzles).toHaveLength(2);
		const sibling = puzzles.find((puzzle) => puzzle.name === 'puzzle 2');
		expect(puzzlehunt.getRound(sibling.parentId).name).toBe('round 1');
		const logChannel = state.findChannelBy('name', 'puzzle-add-solves');
		expect(
			state.messages.get(logChannel.id).map((message) => message.content)
		).toEqual([
			'New puzzle unlocked in round "round 1": "puzzle 1".',
			'New puzzle unlocked in round "round 1": "puzzle 2".',
		]);
	});

	it('reports an error without a parent round in an invalid channel', async () => {
		const interaction = await hunt.run(
			'/add_puzzle name: puzzle 1 url: mock-puzzle-url',
			hunt.discord.serverState.findChannelBy('name', 'belle-bot-admin')
		);
		expect(interaction.editReply).toHaveBeenCalledWith(
			'Either run this command from a puzzle channel (to create a sibling puzzle) or specify the parent_round argument.'
		);
	});
});
