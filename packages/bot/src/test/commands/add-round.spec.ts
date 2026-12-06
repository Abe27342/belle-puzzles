import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChannelType } from 'discord.js';
import { usePostgresBotHunts } from '../postgresBotHunt.js';
import { expectParentChild } from '../testUtils.js';

describe('add_round', () => {
	const createHunt = usePostgresBotHunts();
	let hunt: Awaited<ReturnType<typeof createHunt>>;

	beforeEach(async () => {
		hunt = await createHunt();
	});

	function expectRoundResources(name: string, slug: string) {
		const { channels, roles } = hunt.discord.serverState;
		expect(
			channels
				.map((channel) => channel.name)
				.filter((name) => name.startsWith(slug))
				.sort()
		).toEqual([slug, `${slug}-puzzles`]);
		expect(channels.find((channel) => channel.name === slug).type).toBe(
			ChannelType.GuildCategory
		);
		expect(
			channels.find((channel) => channel.name === `${slug}-puzzles`).type
		).toBe(ChannelType.GuildText);
		expect(roles.map((role) => role.name)).toContain(name);
	}

	it('can create a root round', async () => {
		const interaction = await hunt.run(
			'/add_round name: round 1 url: mock-url'
		);
		expect(interaction.editReply).toHaveBeenCalledWith(
			'Round "round 1" added.'
		);
		expectRoundResources('round 1', 'round-1');
	});

	it('waits for the PostgreSQL save before replying', async () => {
		let release: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const save = hunt.documents.submit.bind(hunt.documents);
		const submit = vi
			.spyOn(hunt.documents, 'submit')
			.mockImplementationOnce(async (scope, request) => {
				await gate;
				return save(scope, request);
			});
		const interactions = vi.spyOn(hunt.discord, 'createCommandInteraction');
		const adding = hunt.run('/add_round name: Pending url: mock-url');
		try {
			await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
			expect(
				interactions.mock.results[0].value.editReply
			).not.toHaveBeenCalled();
		} finally {
			release();
			await adding;
		}
		expect(
			interactions.mock.results[0].value.editReply
		).toHaveBeenCalledWith('Round "Pending" added.');
	});

	it.each(['explicit', 'implicit'] as const)(
		'can create a round with an %s parent round',
		async (parent) => {
			await hunt.run('/add_round name: round 1 url: mock-url');
			const round1Index = hunt.discord.serverState.findChannelBy(
				'name',
				'round-1-puzzles'
			);
			const command = '/add_round name: round 2 url: mock-url-2';
			const interaction =
				parent === 'explicit'
					? await hunt.run(
							`${command} parent_round: <#${round1Index.id}>`
					  )
					: await hunt.run(command, round1Index);
			expect(interaction.editReply).toHaveBeenCalledWith(
				'Round "round 2" added.'
			);
			expectRoundResources('round 2', 'round-2');
			const { puzzlehunt } = await hunt.getContext();
			const rounds = Array.from(puzzlehunt.rounds);
			expectParentChild(
				rounds.find((round) => round.name === 'round 1'),
				rounds.find((round) => round.name === 'round 2')
			);
		}
	);
});
