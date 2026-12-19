import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChannelType, type Client } from 'discord.js';
import { createServer } from 'node:http';
import { HttpHuntDocumentClient } from '@belle-puzzles/puzzlehunt-model/http';
import { createClient } from '../client.js';
import { bootBot } from '../startup.js';
import { MockDiscord } from './mockDiscord.js';
import type { PostgresHuntBackend } from '../postgres-hunt.js';

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

function fixture(login?: () => Promise<string>, allowGuild = true) {
	const discord = new MockDiscord();
	discord.getClient().user.id = '12345';
	vi.stubEnv('CLIENT_ID', '12345');
	if (login) {
		discord.getClient().login = login;
	}
	const order: string[] = [];
	const worker = {
		start: vi.fn(async () => {
			order.push('start');
		}),
		reconcile: vi.fn(async () => {}),
		resync: vi.fn(async () => {}),
		deleteHunt: vi.fn(async () => {}),
		stop: vi.fn(async () => {
			order.push('stop');
		}),
	};
	const backend: PostgresHuntBackend = {
		documents: new HttpHuntDocumentClient({
			baseUrl: 'http://127.0.0.1:3001',
			getToken: () => 'unused',
		}),
		worker,
		close: vi.fn(async () => {
			order.push('pool');
		}),
	};
	const provider = {
		getPuzzlehunt: vi.fn(),
		getActivePuzzlehunt: vi.fn(),
		invalidateActive: vi.fn(),
		close: vi.fn(async () => {
			order.push('provider');
		}),
	};
	const onError = vi.fn(async () => {});
	const client = createClient({
		token: 'mock',
		baseClient: discord.getClient(),
		puzzlehuntProvider: provider,
		postgresHunt: backend,
		allowList: [allowGuild ? discord.getGuild().id : 'another-guild'],
		onError,
	});
	return { client, discord, backend, worker, provider, onError, order };
}

describe('Bot backend lifecycle', () => {
	it.each([true, false])(
		'logs each Discord routing decision once (allowed: %s)',
		async (allowed) => {
			const { client, discord } = fixture(undefined, allowed);
			client.emit('clientReady', client as Client<true>);
			await client.postgresStartup;
			try {
				vi.stubEnv('BELLE_LOG_LEVEL', 'info');
				const info = vi
					.spyOn(console, 'info')
					.mockImplementation(() => {});
				const admitted = vi.spyOn(client, 'pushAsyncWork');
				const guild = discord.getGuild();
				const channel = await guild.channels.create({
					name: 'routing-test',
					type: ChannelType.GuildText,
				});
				const interaction = discord.createCommandInteraction({
					name: 'unknown',
					options: [],
				});
				client.emit('interactionCreate', interaction);
				client.emit('channelUpdate', channel, channel);

				const fields = {
					time: expect.any(String),
					level: 'info',
					component: 'bot',
					guildId: guild.id,
					decision: allowed ? 'process' : 'ignore',
				};
				expect(
					info.mock.calls.map(([line]) => JSON.parse(line))
				).toEqual([
					{ ...fields, event: 'discord.interaction_routed' },
					{
						...fields,
						event: 'discord.channel_update_routed',
						...(allowed && { channelId: channel.id }),
					},
				]);
				expect(admitted.mock.calls.map(([name]) => name)).toEqual(
					allowed ? ['command', 'channelUpdate'] : []
				);
			} finally {
				await client.shutdown();
			}
		}
	);

	it.each(['worker', 'identity', 'login'])(
		'fails process boot and completes shutdown on %s failure',
		async (failure) => {
			const error = new Error('injected startup failure');
			const { client, worker, order } = fixture(
				failure === 'login' ? () => Promise.reject(error) : undefined
			);
			if (failure === 'identity') {
				vi.stubEnv('CLIENT_ID', 'other');
			}
			if (failure === 'worker') {
				worker.start.mockRejectedValueOnce(error);
			}
			const destroy = vi.spyOn(client, 'destroy');
			const log = vi.spyOn(console, 'error').mockImplementation(() => {});
			const listen = vi.fn(() => createServer());
			const previousExitCode = process.exitCode;
			try {
				const boot = bootBot(client, listen);
				if (failure !== 'login') {
					client.emit('clientReady', client as Client<true>);
				}
				await boot.started;
				await boot.stop();
				expect(log).toHaveBeenCalledWith(
					expect.stringContaining('"event":"bot.startup_failed"')
				);
				expect(process.exitCode).toBe(1);
				expect(listen).not.toHaveBeenCalled();
				expect(worker.start).toHaveBeenCalledTimes(
					failure === 'worker' ? 1 : 0
				);
				expect(order).toEqual(['stop', 'provider', 'pool']);
				expect(destroy).toHaveBeenCalledOnce();
			} finally {
				process.exitCode = previousExitCode;
			}
		}
	);

	it('admits HTTP and Discord work only after PostgreSQL verification completes', async () => {
		const { client, worker, discord } = fixture();
		let finish: () => void;
		worker.start.mockImplementation(
			() => new Promise<void>((resolve) => (finish = resolve))
		);
		const server = createServer();
		const listening = new Promise<void>((resolve) =>
			server.once('listening', resolve)
		);
		const listen = vi.fn(() => server.listen(0, '127.0.0.1'));
		const boot = bootBot(client, listen);
		const admitted = vi.spyOn(client, 'pushAsyncWork');
		const interaction = discord.createCommandInteraction({
			name: 'unknown',
			options: [],
		});
		const emit = () => client.emit('interactionCreate', interaction);
		emit();
		client.emit('clientReady', client as Client<true>);
		await vi.waitFor(() => expect(worker.start).toHaveBeenCalledOnce());
		emit();
		expect(admitted.mock.calls.map(([name]) => name)).toEqual(['startup']);
		expect(listen).not.toHaveBeenCalled();
		finish();
		await boot.started;
		expect(listen).toHaveBeenCalledOnce();
		await listening;
		emit();
		expect(admitted.mock.calls.map(([name]) => name)).toContain('command');
		await boot.stop();
		expect(server.listening).toBe(false);
	});

	it('cancels process boot on a signal before Discord is ready', async () => {
		const { client, worker } = fixture(() => new Promise(() => {}));
		const listen = vi.fn(() => createServer());
		const boot = bootBot(client, listen);
		await Promise.resolve();
		await boot.stop();
		await boot.started;
		client.emit('clientReady', client as Client<true>);
		expect(listen).not.toHaveBeenCalled();
		expect(worker.start).not.toHaveBeenCalled();
	});

	it('starts only on ready, once, and stops admission while settling work before the pool closes', async () => {
		const { client, worker, order } = fixture();
		expect(worker.start).not.toHaveBeenCalled();
		client.emit('clientReady', client as Client<true>);
		client.emit('clientReady', client as Client<true>);
		await client.ensurePendingWorkProcessed();
		let finish: () => void;
		client.pushAsyncWork(
			'command',
			new Promise<void>((resolve) => {
				finish = resolve;
			})
		);
		const stopped = client.shutdown();
		const command = vi.spyOn(client.commands.get('create'), 'execute');
		client.emit(
			'interactionCreate',
			new MockDiscord().createCommandInteraction({
				name: 'create',
				options: [],
			})
		);
		expect(command).not.toHaveBeenCalled();
		expect(worker.stop).not.toHaveBeenCalled();
		finish();
		await stopped;
		await client.shutdown();
		expect(order).toEqual(['start', 'stop', 'provider', 'pool']);
		expect(worker.start).toHaveBeenCalledOnce();
	});

	it('awaits worker release and still closes other resources after a settlement failure', async () => {
		const { client, worker, provider, backend, order } = fixture();
		await client.ensurePendingWorkProcessed();
		let finish: () => void;
		worker.stop.mockImplementationOnce(async () => {
			await new Promise<void>((resolve) => {
				finish = resolve;
			});
			order.push('stop');
		});
		provider.close.mockRejectedValueOnce(
			new Error('Uncertain retained command ID')
		);
		const stopped = client.shutdown();
		await vi.waitFor(() => expect(worker.stop).toHaveBeenCalledOnce());
		expect(backend.close).not.toHaveBeenCalled();
		finish();
		await expect(stopped).rejects.toThrow(
			'Bot shutdown could not settle all work'
		);
		expect(backend.close).toHaveBeenCalledOnce();
		expect(order).toEqual(['stop', 'pool']);
	});

	it('does not start if readiness arrives after shutdown', async () => {
		const { client, worker } = fixture();
		await client.shutdown();
		client.emit('clientReady', client as Client<true>);
		expect(worker.start).not.toHaveBeenCalled();
	});

	it('settles asynchronous error replies without busy-looping on a rejected work promise', async () => {
		const { client, onError } = fixture();
		await client.ensurePendingWorkProcessed();
		onError.mockImplementationOnce(async () => {
			await new Promise((resolve) => setTimeout(resolve, 10));
		});
		client.pushAsyncWork(
			'command',
			Promise.reject(new Error('Failed command'))
		);
		await expect(client.ensurePendingWorkProcessed()).rejects.toThrow(
			'Bot work failed.'
		);
		expect(onError).toHaveBeenCalledOnce();
		await client.shutdown();
	});

	it.each(['missing allow list', 'unlisted guild', 'blocked guild'])(
		'uses ordinary guild routing for PostgreSQL lookup: %s',
		(reason) => {
			const discord = new MockDiscord();
			const backend: PostgresHuntBackend = {
				documents: new HttpHuntDocumentClient({
					baseUrl: 'http://127.0.0.1:3001',
					getToken: () => 'unused',
				}),
				worker: {
					start: async () => {},
					stop: async () => {},
					reconcile: async () => {},
					resync: async () => {},
					deleteHunt: async () => {},
				},
				close: async () => {},
			};
			const client = createClient({
				token: 'mock',
				baseClient: discord.getClient(),
				puzzlehuntProvider: {
					getPuzzlehunt: vi.fn(),
					getActivePuzzlehunt: vi.fn(),
					invalidateActive: vi.fn(),
				},
				postgresHunt: backend,
				allowList:
					reason === 'unlisted guild' ? ['other-guild'] : undefined,
				blockList:
					reason === 'blocked guild'
						? [discord.getGuild().id]
						: undefined,
			});
			expect(client.getPostgresHuntForGuild(discord.getGuild().id)).toBe(
				reason === 'missing allow list' ? backend : undefined
			);
		}
	);
});
