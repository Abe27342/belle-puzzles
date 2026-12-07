import {
	afterAll,
	afterEach,
	describe,
	expect,
	it,
	onTestFinished,
	vi,
} from 'vitest';
import { ChannelType, type Client } from 'discord.js';
import { snowflake } from '@belle-puzzles/puzzlehunt-model/document';
import { HttpHuntDocumentClient } from '@belle-puzzles/puzzlehunt-model/http';
import { createClient } from '../../client.js';
import { MockDiscord } from '../mockDiscord.js';
import { usePostgresBotHunts } from '../postgresBotHunt.js';
import { runCommand } from '../testUtils.js';

const createCommand =
	'/create name: test-hunt folder_link: https://drive.google.com/drive/folders/mock-folder-id?usp=sharing';

vi.hoisted(() => vi.stubEnv('CLIENT_ID', '12345'));

async function fixture() {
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
		puzzlehuntProvider: {
			getPuzzlehunt: vi.fn(),
			getActivePuzzlehunt: vi.fn(),
			invalidateActive: vi.fn(),
		},
		postgresHunt: {
			documents,
			worker: {
				start: vi.fn(),
				stop: vi.fn(),
				reconcile: vi.fn(),
				resync: vi.fn(),
				deleteHunt: vi.fn(),
			},
			close: vi.fn(),
		},
	});
	onTestFinished(() => client.shutdown());
	client.emit('clientReady', client as Client<true>);
	await client.postgresStartup;
	async function expectRefusal(command: string, reason: string) {
		const interactions = vi.spyOn(discord, 'createCommandInteraction');
		await expect(runCommand(command, client, discord)).rejects.toThrow();
		expect(
			interactions.mock.results[0].value.editReply
		).toHaveBeenLastCalledWith({
			content: expect.stringContaining(reason),
		});
		expect(discord.getClient().rest.post).not.toHaveBeenCalled();
		expect(discord.getClient().rest.delete).not.toHaveBeenCalled();
	}
	return { client, discord, fetch, expectRefusal };
}

afterEach(() => vi.restoreAllMocks());
afterAll(() => vi.unstubAllEnvs());

describe('create', () => {
	const createHunt = usePostgresBotHunts();

	it('saves the provisioned Discord resources in the active hunt configuration', async () => {
		const { discord, documents, getContext } = await createHunt();
		const { guildId, huntId, document } = await documents.readActive(
			discord.getGuild().id
		);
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
		const adminChannelId = channelId('belle-bot-admin');
		const context = await getContext();
		expect(context.adminChannelId).toBe(adminChannelId);
		expect(context.address).toEqual({ guildId, huntId });
		expect(state.messages.get(adminChannelId) ?? []).toEqual([]);
		expect(discord.getClient().rest.get).not.toHaveBeenCalled();
	});

	it('does not open a model if the active hunt belongs to a different guild', async () => {
		const { client, discord, documents, getContext } = await createHunt();
		const snapshot = await documents.readActive(discord.getGuild().id);
		client.puzzlehuntProvider.invalidateActive(snapshot.guildId);
		vi.spyOn(documents, 'readActive').mockResolvedValueOnce({
			...snapshot,
			guildId: snowflake('another-guild'),
		});
		const open = vi.spyOn(client.puzzlehuntProvider, 'getPuzzlehunt');
		await expect(getContext()).rejects.toMatchObject({ status: 409 });
		expect(open).not.toHaveBeenCalled();
	});

	it('rejects a non-text name collision instead of guessing the admin channel', async () => {
		const { client, discord, getContext } = await createHunt();
		await discord.getGuild().channels.create({
			name: 'belle-bot-admin',
			type: ChannelType.GuildCategory,
		});
		const open = vi.spyOn(client.puzzlehuntProvider, 'getPuzzlehunt');
		await expect(getContext()).rejects.toMatchObject({ status: 409 });
		expect(open).not.toHaveBeenCalled();
	});

	it.each([
		[createCommand, 'Could not confirm PostgreSQL hunt creation'],
		[
			'/reset_server',
			'Could not verify that the puzzlehunt database is empty',
		],
	])(
		'refuses %s when the database is unavailable',
		async (command, reason) => {
			const { fetch, expectRefusal } = await fixture();
			fetch.mockRejectedValue(new Error('Service unavailable'));
			await expectRefusal(command, reason);
		}
	);

	it('refuses to reset if even an inactive hunt remains without an admin channel', async () => {
		const { discord, fetch, expectRefusal } = await fixture();
		fetch.mockResolvedValueOnce(
			Response.json({
				guildId: discord.getGuild().id,
				hunts: [
					{
						huntId: crypto.randomUUID(),
						name: 'Old hunt',
						active: false,
					},
				],
			})
		);
		await expectRefusal('/reset_server', 'guild with PostgreSQL hunts');
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it.each([createCommand, '/reset_server'])(
		'refuses %s if Discord has an ambiguous admin channel, without reading messages',
		async (command) => {
			const { discord, expectRefusal } = await fixture();
			const guild = discord.getGuild();
			await guild.channels.create({ name: 'belle-bot-admin' });
			await guild.channels.create({
				name: 'belle-bot-admin',
				type: ChannelType.GuildCategory,
			});
			vi.mocked(discord.getClient().rest.post).mockClear();
			await expectRefusal(
				command,
				'existing PostgreSQL hunt or partial setup'
			);
			expect(discord.getClient().rest.get).not.toHaveBeenCalled();
		}
	);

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
