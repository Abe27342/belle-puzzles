import { describe, expect, it } from 'vitest';
import { readServiceConfiguration } from '../config.js';

const database = {
	DATABASE_URL: 'postgresql://localhost/belle_test',
	VITE_BELLE_BOT_CLIENT_ID: '456',
};

describe('Puzzlehunt service configuration', () => {
	it('defaults to a separate service port without a development authentication bypass', () => {
		expect(readServiceConfiguration(database)).toMatchObject({
			host: '0.0.0.0',
			port: 3001,
			userRequestsPerMinute: 120,
			ipRequestsPerMinute: 6000,
			discordClientId: database.VITE_BELLE_BOT_CLIENT_ID,
			allowedOrigins: [],
			serviceToken: undefined,
		});
	});

	it('allows loopback, an ephemeral port, and explicit local browser origins', () => {
		expect(
			readServiceConfiguration({
				...database,
				HOST: '127.0.0.1',
				PORT: '0',
				PUZZLEHUNT_ALLOWED_ORIGINS:
					'http://localhost:9000/, https://example.test',
			})
		).toMatchObject({
			host: '127.0.0.1',
			port: 0,
			allowedOrigins: ['http://localhost:9000', 'https://example.test'],
		});
	});

	it.each(['', ' ', '-1', '65536', '1.5', '0x10', '1e3'])(
		'rejects invalid ports (%s)',
		(PORT) => {
			expect(() =>
				readServiceConfiguration({ ...database, PORT })
			).toThrow('PORT');
		}
	);

	it.each([1, 37, Number.MAX_SAFE_INTEGER])(
		'accepts a user request limit of %s per minute',
		(limit) => {
			expect(
				readServiceConfiguration({
					...database,
					PUZZLEHUNT_USER_REQUESTS_PER_MINUTE: String(limit),
					PUZZLEHUNT_IP_REQUESTS_PER_MINUTE: String(limit),
				})
			).toMatchObject({
				userRequestsPerMinute: limit,
				ipRequestsPerMinute: limit,
			});
		}
	);

	it.each([
		'',
		' 1',
		'0',
		'-1',
		'1.5',
		'1e3',
		'0x10',
		'NaN',
		'Infinity',
		String(Number.MAX_SAFE_INTEGER + 1),
	])('rejects invalid user request limits (%s)', (limit) => {
		for (const name of [
			'PUZZLEHUNT_IP_REQUESTS_PER_MINUTE',
			'PUZZLEHUNT_USER_REQUESTS_PER_MINUTE',
		]) {
			expect(() =>
				readServiceConfiguration({ ...database, [name]: limit })
			).toThrow(name);
		}
	});

	it.each([
		'*',
		'https://example.test/path',
		'https://name:password@example.test',
		'https://example.test?query',
	])('rejects non-origin CORS configuration (%s)', (origin) => {
		expect(() =>
			readServiceConfiguration({
				...database,
				PUZZLEHUNT_ALLOWED_ORIGINS: origin,
			})
		).toThrow('PUZZLEHUNT_ALLOWED_ORIGINS');
	});

	it('requires a database URL and does not print its value in configuration errors', () => {
		expect(() => readServiceConfiguration({})).toThrow(
			'DATABASE_URL is required'
		);
		expect(() =>
			readServiceConfiguration({ DATABASE_URL: 'not-a-postgres-url' })
		).toThrow('must be a PostgreSQL connection URL');
	});

	it('validates the trusted-service credential without requiring a Discord bot credential', () => {
		expect(() =>
			readServiceConfiguration({
				...database,
				PUZZLEHUNT_SERVICE_TOKEN: 'short',
			})
		).toThrow('at least 32');
		expect(
			readServiceConfiguration({
				...database,
				PUZZLEHUNT_SERVICE_TOKEN: 'x'.repeat(32),
			}).serviceToken
		).toBe('x'.repeat(32));
	});

	it.each([undefined, '', 'not-an-application-id'])(
		'requires the shared Discord OAuth application ID (%s)',
		(VITE_BELLE_BOT_CLIENT_ID) => {
			expect(() =>
				readServiceConfiguration({
					...database,
					VITE_BELLE_BOT_CLIENT_ID,
				})
			).toThrow('VITE_BELLE_BOT_CLIENT_ID');
		}
	);
});
