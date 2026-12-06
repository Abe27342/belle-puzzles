import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { ChannelType } from 'discord.js';
import { usePostgresBotHunts } from '../postgresBotHunt.js';
import { runCommand } from '../testUtils.js';

vi.hoisted(() => vi.stubEnv('CLIENT_ID', '12345'));
vi.mock('../../integrations/google.js');
afterAll(() => vi.unstubAllEnvs());
afterEach(() => vi.restoreAllMocks());

describe('admin-channel hunt collection', () => {
	const setup = usePostgresBotHunts();

	it('pages long listings without exceeding the Discord message limit', async () => {
		const { discord, client, documents } = await setup();
		const guild = discord.getGuild();
		const admin = discord.serverState.findChannelBy(
			'name',
			'belle-bot-admin'
		);
		const name = '*'.repeat(500);
		for (let i = 0; i < 8; ++i) await documents.create(guild.id, { name });
		const { huntId } = await documents.readActive(guild.id);
		const page = async (n: number) => {
			const interaction = await runCommand(
				`/hunts list page: ${n}`,
				client,
				discord,
				admin
			);
			const reply = vi.mocked(interaction.editReply).mock.lastCall?.[0];
			if (typeof reply !== 'object' || !('content' in reply))
				throw new Error('Expected a text reply.');
			return reply.content;
		};
		const first = await page(1);
		expect(first.length).toBeLessThanOrEqual(2000);
		expect(first).toContain('page 1/2');
		expect(first).not.toContain(huntId);
		expect(await page(2)).toContain(huntId);
		expect(await page(3)).toContain('page from 1 to 2');
	});

	it('lists and switches by ID, even when the current hunt is incompletely configured', async () => {
		const { discord, client, documents, getContext } = await setup();
		const guild = discord.getGuild();
		const admin = discord.serverState.findChannelBy(
			'name',
			'belle-bot-admin'
		);
		const original = await documents.readActive(guild.id);
		const incomplete = await documents.create(guild.id, {
			name: 'Incomplete',
		});
		const foreign = await documents.create('another-guild', {
			name: 'Invisible',
		});
		const list = () => runCommand('/hunts list', client, discord, admin);
		const first = await list();
		const message = vi.mocked(first.editReply).mock.lastCall?.[0];
		expect(message).toMatchObject({
			content: expect.stringContaining(
				`**Active**: Incomplete  \`${incomplete.huntId}\``
			),
		});
		expect(message).toMatchObject({
			content: expect.stringContaining(original.huntId),
		});
		expect(message).not.toMatchObject({
			content: expect.stringContaining(foreign.huntId),
		});
		for (const action of ['set_active', 'delete']) {
			const denied = await runCommand(
				`/hunts ${action} hunt_id: ${foreign.huntId}`,
				client,
				discord,
				admin
			);
			expect(denied.editReply).toHaveBeenCalledWith(
				expect.objectContaining({
					content: expect.stringContaining('No hunt with that ID'),
				})
			);
		}
		await runCommand(
			`/hunts set_active hunt_id: ${original.huntId}`,
			client,
			discord,
			admin
		);
		expect((await getContext()).address.huntId).toBe(original.huntId);
		expect((await list()).editReply).toHaveBeenCalledWith(
			expect.objectContaining({
				content: expect.stringContaining(
					`**Active**: test-hunt  \`${original.huntId}\``
				),
			})
		);
	});

	it('rejects every subcommand outside the unique admin channel before touching the collection', async () => {
		const { discord, client, documents } = await setup();
		const guild = discord.getGuild();
		const logs = discord.serverState.findChannelBy(
			'name',
			'puzzle-updates'
		);
		const admin = discord.serverState.findChannelBy(
			'name',
			'belle-bot-admin'
		);
		const id = (await documents.readActive(guild.id)).huntId;
		const reads = vi.spyOn(documents, 'list');
		const creates = vi.spyOn(documents, 'create');
		const switches = vi.spyOn(documents, 'selectActive');
		const deletes = vi.spyOn(client.postgresHunt.worker, 'deleteInactive');
		for (const command of [
			'list',
			'create name: Second folder_link: https://drive.google.com/drive/folders/new?usp=sharing',
			`set_active hunt_id: ${id}`,
			`delete hunt_id: ${id} confirm: true`,
		]) {
			await expect(
				runCommand(`/hunts ${command}`, client, discord, logs)
			).rejects.toThrow();
		}
		await guild.channels.create({
			name: 'belle-bot-admin',
			type: ChannelType.GuildCategory,
		});
		await expect(
			runCommand('/hunts list', client, discord, admin)
		).rejects.toThrow();
		for (const spy of [reads, creates, switches, deletes])
			expect(spy).not.toHaveBeenCalled();
	});

	it('only deletes a confirmed inactive hunt, retaining its Discord resources and the active hunt', async () => {
		const { discord, client, documents } = await setup();
		const id = (await documents.readActive(discord.getGuild().id)).huntId;
		const admin = discord.serverState.findChannelBy(
			'name',
			'belle-bot-admin'
		);
		const cmd = (suffix: string) =>
			runCommand(
				`/hunts delete hunt_id: ${id}${suffix}`,
				client,
				discord,
				admin
			);
		const deleteHunt = vi.spyOn(
			client.postgresHunt.worker,
			'deleteInactive'
		);
		const active = await cmd(' confirm: true');
		expect(active.editReply).toHaveBeenCalledWith(
			expect.objectContaining({
				content: expect.stringContaining(
					'Cannot delete the active hunt'
				),
			})
		);
		const next = await documents.create(discord.getGuild().id, {
			name: 'New',
		});
		for (const suffix of ['', ' confirm: false']) {
			const preview = await cmd(suffix);
			expect(preview.editReply).toHaveBeenCalledWith(
				expect.objectContaining({
					content: expect.stringContaining('Nothing deleted'),
				})
			);
		}
		expect(deleteHunt).not.toHaveBeenCalled();
		const channels = discord.serverState.channels.map(({ id }) => id);
		const roles = discord.serverState.roles.map(({ id }) => id);
		const confirmed = await cmd(' confirm: true');
		expect(confirmed.editReply).toHaveBeenCalledWith(
			expect.objectContaining({
				content: expect.stringContaining('from PostgreSQL'),
			})
		);
		expect((await documents.list(next.guildId)).hunts).toEqual([
			{ huntId: next.huntId, name: 'New', active: true },
		]);
		expect(discord.serverState.channels.map(({ id }) => id)).toEqual(
			channels
		);
		expect(discord.serverState.roles.map(({ id }) => id)).toEqual(roles);
		expect(discord.getClient().rest.delete).not.toHaveBeenCalled();
	});
});
