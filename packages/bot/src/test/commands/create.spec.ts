import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Client } from 'discord.js';
import { HttpHuntDocumentClient } from '@belle-puzzles/puzzlehunt-model/http';
import { createClient } from '../../client.js';
import * as fluid from '../../fluid/client.js';
import { MockDiscord } from '../mockDiscord.js';
import { usePostgresBotHunts } from '../postgresBotHunt.js';
import { runCommand } from '../testUtils.js';

const createCommand =
	'/create name: test-hunt folder_link: https://drive.google.com/drive/folders/mock-folder-id?usp=sharing';

async function fixture(withPostgres = true) {
	const discord = new MockDiscord();
	const fetch = vi.fn<typeof globalThis.fetch>();
	const documents = new HttpHuntDocumentClient({
		baseUrl: 'https://unused.test',
		getToken: () => 'unused',
		fetch,
	});
	const client = createClient({
		token: 'mock-token',
		baseClient: discord.getClient(),
		puzzlehuntProvider: { getPuzzlehunt: vi.fn() },
		postgresHunt: withPostgres
			? {
					documents,
					worker: {
						start: vi.fn(),
						stop: vi.fn(),
						reconcile: vi.fn(),
						resync: vi.fn(),
					},
					close: vi.fn(),
			  }
			: undefined,
	});
	onTestFinished(() => client.shutdown());
	client.emit('clientReady', client as Client<true>);
	await client.postgresStartup;
	return { client, discord, fetch };
}

afterEach(() => vi.restoreAllMocks());

describe('create', () => {
	const createHunt = usePostgresBotHunts();

	it('saves the provisioned Discord resources in the active hunt configuration', async () => {
		const { discord, documents } = await createHunt();
		const { document } = await documents.readActive(discord.getGuild().id);
		const state = discord.serverState;
		const channelId = (name: string) =>
			state.findChannelBy('name', name).id;
		expect(state.roles.map((role) => role.name)).toEqual(['All Puzzles']);
		expect(state.findChannelBy('name', 'puzzle-updates').parent_id).toBe(
			channelId('logs')
		);
		expect(document.configuration).toEqual({
			googleFolderId: 'mock-folder-id',
			indexId: channelId('puzzle-index'),
			allPuzzlesRoleId: state.roles[0].id,
			loggingChannelIds: {
				puzzleAdd: channelId('puzzle-add-solves'),
				puzzleSolve: channelId('puzzle-add-solves'),
				puzzleStatusUpdate: channelId('puzzle-updates'),
			},
		});
	});

	it('explains a missing backend before creating any Discord or Fluid resources', async () => {
		const { client, discord } = await fixture(false);
		const interactions = vi.spyOn(discord, 'createCommandInteraction');
		const fluidClient = vi.spyOn(fluid, 'makeFluidClient');
		await expect(
			runCommand(createCommand, client, discord)
		).rejects.toThrow();
		expect(
			interactions.mock.results[0].value.editReply
		).toHaveBeenLastCalledWith({
			content: expect.stringContaining(
				'A PostgreSQL backend is required'
			),
		});
		expect(discord.getClient().rest.post).not.toHaveBeenCalled();
		expect(fluidClient).not.toHaveBeenCalled();
	});

	it('keeps an existing Fluid pin without provisioning a replacement', async () => {
		const { client, discord, fetch } = await fixture();
		const admin = await discord
			.getGuild()
			.channels.create({ name: 'belle-bot-admin' });
		const pin = {
			name: 'Legacy hunt',
			indexId: 'index',
			allPuzzlesRoleId: 'role',
			googleFolderId: 'folder',
			fluidFileId: 'legacy-file',
		};
		await (await admin.send(JSON.stringify(pin))).pin();
		vi.mocked(discord.getClient().rest.post).mockClear();
		const interaction = await runCommand(createCommand, client, discord);
		expect(interaction.editReply).toHaveBeenLastCalledWith(
			expect.stringContaining(
				'The existing Fluid pin will not be replaced.'
			)
		);
		expect(fetch).not.toHaveBeenCalled();
		expect(discord.getClient().rest.post).not.toHaveBeenCalled();
		const [message] = [...discord.serverState.messages.values()].flat();
		expect(message.pinned).toBe(true);
		expect(JSON.parse(message.content)).toEqual(pin);
	});

	it('rejects invalid folder links before creating resources', async () => {
		const { client, discord, fetch } = await fixture();
		const interaction = await runCommand(
			createCommand.replace('?usp=sharing', '?usp=not-a-share-link'),
			client,
			discord
		);
		expect(interaction.editReply).toHaveBeenLastCalledWith(
			expect.stringContaining('Invalid Google Drive folder link.')
		);
		expect(fetch).not.toHaveBeenCalled();
		expect(discord.getClient().rest.post).not.toHaveBeenCalled();
	});
});
