import { describe, expect, it, vi } from 'vitest';
import {
	postgresHuntForGuild,
	readPostgresHuntConfiguration,
} from '../postgres-hunt-config.js';
import { createPostgresHuntBackend } from '../postgres-hunt.js';
import { createClient } from '../client.js';
import { MockDiscord } from './mockDiscord.js';

vi.mock('../register-env/index.js', () => ({}));

const environment = {
	POSTGRES_HUNT_GUILD_IDS: '123,456',
	GUILD_ALLOW_LIST: '123,456,789',
	DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/local_hunts',
	PUZZLEHUNT_SERVICE_BASE_URL: 'http://127.0.0.1:3001',
	PUZZLEHUNT_SERVICE_TOKEN: 'local-test-token-'.repeat(3),
	CLIENT_ID: '12345',
	VITE_BELLE_BOT_CLIENT_ID: '12345',
};

describe('PostgreSQL opt-in', () => {
	it('attaches a backend only on opt-in and selects only configured guilds', async () => {
		const getGuild = vi.fn();
		const onError = vi.fn();
		expect(
			createPostgresHuntBackend({}, getGuild, onError)
		).toBeUndefined();
		const backend = createPostgresHuntBackend(
			environment,
			getGuild,
			onError
		);
		const client = createClient({
			baseClient: new MockDiscord().getClient(),
			puzzlehuntProvider: { getPuzzlehunt: vi.fn() },
			token: 'mock',
			allowList: ['123', '456', '789'],
			postgresHunt: backend,
		});
		expect(backend).toBeDefined();
		expect(client.getPostgresHuntForGuild('456')).toBe(backend);
		expect(client.getPostgresHuntForGuild('789')).toBeUndefined();
		expect(postgresHuntForGuild(undefined, '456')).toBeUndefined();
		expect(getGuild).not.toHaveBeenCalled();
		await backend?.close();
	});

	it('ignores database/service settings without an explicit opt-in', () => {
		expect(
			readPostgresHuntConfiguration({
				DATABASE_URL: 'postgresql://remote.example/production',
				PUZZLEHUNT_SERVICE_BASE_URL: 'invalid',
			})
		).toBeUndefined();
	});

	it('needs no allowlist to opt in', () => {
		expect(
			readPostgresHuntConfiguration({
				...environment,
				GUILD_ALLOW_LIST: undefined,
			})
		).toEqual({
			guildIds: ['123', '456'],
			databaseUrl: environment.DATABASE_URL,
			serviceBaseUrl: environment.PUZZLEHUNT_SERVICE_BASE_URL,
		});
	});

	it('uses verified TLS for the hosted database and keeps bot HTTP on the shared listener', () => {
		const databaseUrl = 'postgresql://db.example/hunts?sslmode=verify-full';
		const hosted = {
			...environment,
			DATABASE_URL: databaseUrl,
			PUZZLEHUNT_SERVICE_BASE_URL: 'https://unused.example',
		};
		expect(readPostgresHuntConfiguration(hosted, 3100)).toEqual({
			guildIds: ['123', '456'],
			databaseUrl,
			serviceBaseUrl: 'http://127.0.0.1:3100/puzzlehunt',
		});
		expect(() => readPostgresHuntConfiguration(hosted)).toThrow(
			/DATABASE_URL/
		);
	});

	it.each([
		'',
		'?sslmode=require',
		'?sslmode=disable',
		'?sslmode=verify-full&host=elsewhere',
	])(
		'rejects a hosted database without verified TLS or with query overrides: %s',
		(query) => {
			expect(() =>
				readPostgresHuntConfiguration(
					{
						...environment,
						DATABASE_URL: `postgresql://db.example/hunts${query}`,
					},
					3000
				)
			).toThrow(/DATABASE_URL/);
		}
	);

	it.each([
		[undefined, '123', ['456']],
		['123', undefined, ['123']],
		['123', '123', ['123']],
		['789', undefined, undefined],
	] as const)(
		'scopes the backend and worker to the guilds this instance handles',
		async (allow, block, expected) => {
			const backend = createPostgresHuntBackend(
				{
					...environment,
					GUILD_ALLOW_LIST: allow,
					GUILD_BLOCK_LIST: block,
				},
				vi.fn(),
				vi.fn()
			);
			expect(backend?.guildIds).toEqual(expected);
			await backend?.close();
		}
	);

	it.each([
		{ POSTGRES_HUNT_GUILD_IDS: '' },
		{ POSTGRES_HUNT_GUILD_IDS: '123,' },
		{ DATABASE_URL: 'postgres://remote.example/local_hunts' },
		{ DATABASE_URL: 'postgres://127.0.0.1/local?host=remote.example' },
		{ DATABASE_URL: 'https://127.0.0.1/local' },
		{ PUZZLEHUNT_SERVICE_BASE_URL: undefined },
		{ PUZZLEHUNT_SERVICE_BASE_URL: 'http://remote.example:3001' },
		{ PUZZLEHUNT_SERVICE_BASE_URL: 'http://127.0.0.1:3001?token=secret' },
		{ PUZZLEHUNT_SERVICE_BASE_URL: 'http://name:secret@127.0.0.1:3001' },
		{ PUZZLEHUNT_SERVICE_TOKEN: '' },
		{ CLIENT_ID: undefined },
		{ VITE_BELLE_BOT_CLIENT_ID: 'different' },
	])('rejects unsafe opt-in configuration: %j', (overrides) => {
		expect(() =>
			readPostgresHuntConfiguration({ ...environment, ...overrides })
		).toThrow();
	});
});
