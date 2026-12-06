import { describe, expect, it } from 'vitest';
import { readPostgresHuntConfiguration } from '../postgres-hunt-config.js';

const environment = {
	DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/local_hunts',
	PUZZLEHUNT_SERVICE_BASE_URL: 'http://127.0.0.1:3001',
	PUZZLEHUNT_SERVICE_TOKEN: 'local-test-token-'.repeat(3),
	CLIENT_ID: '12345',
	VITE_BELLE_BOT_CLIENT_ID: '12345',
};

describe('PostgreSQL bot configuration', () => {
	it('allows an unconfigured standalone bot, but never a combined host without PostgreSQL', () => {
		expect(readPostgresHuntConfiguration({})).toBeUndefined();
		expect(() => readPostgresHuntConfiguration({}, 3000)).toThrow(
			/DATABASE_URL/
		);
	});

	it('needs no guild allowlist to configure PostgreSQL', () => {
		expect(readPostgresHuntConfiguration(environment)).toEqual({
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
		{ DATABASE_URL: undefined },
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
	])(
		'rejects unsafe or incomplete PostgreSQL configuration: %j',
		(overrides) => {
			expect(() =>
				readPostgresHuntConfiguration({ ...environment, ...overrides })
			).toThrow();
		}
	);
});
