import { createServer } from 'node:http';
import type { Server } from 'node:http';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	AggregationTemporality,
	InMemoryMetricExporter,
	MeterProvider,
	PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import {
	BasicTracerProvider,
	InMemorySpanExporter,
	SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { createHuntTelemetry, noopHuntTelemetry } from '../telemetry.js';
import {
	HuntCommandError,
	snowflake,
} from '@belle-puzzles/puzzlehunt-model/document';
import type {
	HuntCommand,
	HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';
import {
	createPuzzlehuntApp,
	type HuntAuthorizer,
	type PuzzlehuntAppOptions,
} from '../app.js';
import { createDiscordHuntAuthorizer, DiscordRateLimitError } from '../auth.js';
import { HuntChangesUnavailableError } from '../changes.js';
import { createRequestLimits } from '../request-limits.js';
import type { HuntChangeFeed } from '../changes.js';

const huntId = '00000000-0000-4000-8000-000000000001';
const nodeId = '00000000-0000-4000-8000-000000000003';
const snapshot: HuntSnapshot = {
	huntId,
	guildId: snowflake('guild'),
	schemaVersion: 1,
	revision: 1,
	document: { name: 'Hunt', configuration: {}, nodes: {} },
};
const servers: Server[] = [];
const controllers: AbortController[] = [];
const cleanups: (() => void)[] = [];
afterEach(async () => {
	for (const controller of controllers.splice(0)) {
		controller.abort();
	}
	for (const cleanup of cleanups.splice(0)) {
		cleanup();
	}
	await Promise.all(
		servers
			.splice(0)
			.map(
				(server) =>
					new Promise<void>((resolve, reject) =>
						server.close((error) =>
							error ? reject(error) : resolve()
						)
					)
			)
	);
});

async function fixture(
	mountPath?: string,
	overrides: Pick<PuzzlehuntAppOptions, 'telemetry'> = {},
	userRequestsPerMinute?: number,
	ipRequestsPerMinute?: number
) {
	const listeners = new Set<{
		revision: (value: number) => void;
		disconnected: () => void;
	}>();
	const changes: HuntChangeFeed = {
		subscribe: vi.fn((_id, revision, disconnected) => {
			const listener = { revision, disconnected };
			listeners.add(listener);
			return () => listeners.delete(listener);
		}),
	};
	const disconnect = () => {
		for (const listener of [...listeners]) {
			listener.disconnected();
		}
	};
	cleanups.push(disconnect);
	const store = {
		create: vi.fn(async (_guildId, _request) => snapshot),
		list: vi.fn(async (guildId) => ({
			guildId: snowflake(guildId),
			hunts: [{ huntId, name: 'Hunt', active: true }],
		})),
		selectActive: vi.fn(async (_scope) => snapshot),
		read: vi.fn(async () => snapshot),
		readActive: vi.fn(async () => snapshot),
		readRevision: vi.fn(async () => snapshot.revision),
		readUpdates: vi.fn(async () => ({
			type: 'snapshot' as const,
			snapshot,
		})),
		submit: vi.fn(async (_scope, request) => ({
			snapshot,
			receipt: { commandId: request.commandId, committedRevision: 1 },
			replayed: false,
		})),
	};
	const authorize = vi.fn<HuntAuthorizer>(async () => ({
		kind: 'user',
		userId: '1',
	}));
	const onError = vi.fn();
	const app = createPuzzlehuntApp({
		store,
		changes,
		authorize,
		onError,
		...overrides,
		requestLimits: createRequestLimits({
			userRequestsPerMinute,
			ipRequestsPerMinute,
		}),
		allowedOrigins: ['https://allowed.test'],
	});
	const host =
		mountPath === undefined
			? app
			: express()
					.get('/bot-health', (_req, res) => res.json({ bot: true }))
					.use(mountPath, app);
	const server = createServer(host);
	servers.push(server);
	await new Promise<void>((resolve) =>
		server.listen(0, '127.0.0.1', resolve)
	);
	const address = server.address();
	if (!address || typeof address === 'string') {
		throw new Error('Expected local port.');
	}
	const url = `http://127.0.0.1:${address.port}${
		mountPath ?? ''
	}/guilds/guild/hunts/${huntId}`;
	const controller = new AbortController();
	controllers.push(controller);
	return {
		url,
		store,
		authorize,
		onError,
		changes,
		listeners,
		disconnect,
		controller,
	};
}

function hold() {
	let release!: () => void;
	const pending = new Promise<void>((resolve) => (release = resolve));
	cleanups.push(release);
	return { pending, release };
}

describe('In-flight HTTP delta reads', () => {
	it('shares one in-flight delta only after each caller passes authorization', async () => {
		const telemetry = {
			...noopHuntTelemetry,
			request: vi.fn(noopHuntTelemetry.request),
		};
		const phase = vi.spyOn(telemetry, 'phase');
		const f = await fixture(undefined, { telemetry });
		const gate = hold();
		f.store.readUpdates.mockImplementation(async () => {
			await gate.pending;
			return { type: 'snapshot', snapshot };
		});
		const url = `${f.url}?since=1`;
		const first = fetch(url, {
			headers: { Authorization: 'Bearer alice' },
			signal: f.controller.signal,
		});
		await vi.waitFor(() =>
			expect(f.store.readUpdates).toHaveBeenCalledOnce()
		);
		const second = fetch(`${f.url}?since=%31`, {
			headers: { Authorization: 'Bearer bob' },
		});
		await vi.waitFor(() =>
			expect(
				phase.mock.calls.filter(([name]) => name === 'hunt.read')
			).toHaveLength(2)
		);
		f.authorize.mockRejectedValueOnce(
			new HuntCommandError('forbidden', 'Not a member.')
		);
		expect((await fetch(url)).status).toBe(403);
		expect(f.authorize.mock.calls).toEqual([
			['Bearer alice', 'guild'],
			['Bearer bob', 'guild'],
			[undefined, 'guild'],
		]);
		expect(telemetry.request).toHaveBeenCalledTimes(3);
		f.controller.abort();
		await expect(first).rejects.toMatchObject({ name: 'AbortError' });
		gate.release();
		expect(await (await second).json()).toEqual({
			type: 'snapshot',
			snapshot,
		});
		expect(f.store.readUpdates).toHaveBeenCalledExactlyOnceWith(
			{ guildId: 'guild', huntId },
			1
		);
	});

	it('reads command readback independently and refreshes the same GET cursor after settlement', async () => {
		const f = await fixture();
		const gate = hold();
		let current = snapshot;
		f.store.submit.mockImplementation(async (_scope, { commandId }) => {
			current = { ...current, revision: 2 };
			return {
				snapshot: current,
				receipt: { commandId, committedRevision: 2 },
				replayed: false,
			};
		});
		f.store.readUpdates
			.mockImplementationOnce(async () => {
				await gate.pending;
				return { type: 'snapshot', snapshot };
			})
			.mockImplementation(async () => ({
				type: 'snapshot',
				snapshot: current,
			}));
		const before = fetch(`${f.url}?since=1`);
		await vi.waitFor(() =>
			expect(f.store.readUpdates).toHaveBeenCalledOnce()
		);
		const command = fetch(`${f.url}/commands?since=1`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				commandId: '00000000-0000-4000-8000-000000000002',
				command: { type: 'add', nodes: [] },
			}),
		});
		await vi.waitFor(() =>
			expect(f.store.readUpdates).toHaveBeenCalledTimes(2)
		);
		expect(await (await command).json()).toMatchObject({
			update: { snapshot: { revision: 2 } },
		});
		gate.release();
		expect(await (await before).json()).toMatchObject({
			snapshot: { revision: 1 },
		});
		expect(await (await fetch(`${f.url}?since=1`)).json()).toMatchObject({
			snapshot: { revision: 2 },
		});
		expect(f.store.readUpdates).toHaveBeenCalledTimes(3);
	});
});

describe('Scoped SSE and synchronization routes (injected store)', () => {
	it('charges SSE, reads and writes to the verified user across tokens; only trusted service calls bypass', async () => {
		const f = await fixture(undefined, undefined, 1);
		const discord = vi.fn<typeof fetch>(async (url, init) => {
			if (String(url).endsWith('/oauth2/@me')) {
				const token = new Headers(init?.headers).get('Authorization');
				return Response.json({
					application: { id: '10' },
					user: { id: token === 'Bearer bob' ? '2' : '1' },
					expires: new Date(Date.now() + 300_000).toISOString(),
				});
			}
			return Response.json([{ id: '123' }, { id: '456' }]);
		});
		f.authorize.mockImplementation(
			createDiscordHuntAuthorizer({
				discordClientId: '10',
				serviceToken: 'trusted',
				fetch: discord,
			})
		);
		const url = f.url.replace('/guilds/guild/', '/guilds/123/');
		const call = (path: string, credential: string, method = 'GET') =>
			fetch(path, { method, headers: { Authorization: credential } });
		const stream = await call(`${url}/changes`, 'Bearer alice');
		expect(stream.status).toBe(200);
		f.disconnect();
		await stream.text();
		const otherGuild = url.replace('/guilds/123/', '/guilds/456/');
		const denied = await call(
			`${otherGuild}/commands`,
			'Bearer rotated',
			'POST'
		);
		expect(denied.status).toBe(429);
		expect(await denied.json()).toMatchObject({
			error: { code: 'rate-limited' },
		});
		expect(f.store.submit).not.toHaveBeenCalled();
		expect((await call(url, 'Bearer bob')).status).toBe(200);
		expect((await call(`${url}/changes`, 'Bearer bob')).status).toBe(429);
		expect(f.changes.subscribe).toHaveBeenCalledOnce();
		expect((await call(url, 'Service invalid')).status).toBe(401);
		expect((await call(url, 'Bearer trusted')).status).toBe(401);
		for (let i = 0; i < 2; i++) {
			expect((await call(url, 'Service trusted')).status).toBe(200);
		}
		expect(discord).toHaveBeenCalledTimes(6);
		expect((await fetch(`${new URL(url).origin}/liveness`)).status).toBe(
			200
		);
	});

	it("returns Retry-After in whole seconds until each user's own window expires", async () => {
		const f = await fixture(undefined, undefined, 1);
		f.authorize.mockImplementation(async (token) => ({
			kind: 'user',
			userId: token === 'Bearer bob' ? '2' : '1',
		}));
		const read = (user: string) =>
			fetch(f.url, { headers: { Authorization: `Bearer ${user}` } });
		const start = Date.now();
		const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
		try {
			expect((await read('alice')).status).toBe(200);
			clock.mockReturnValue(start + 58_500);
			expect((await read('bob')).status).toBe(200);
			const limited = await read('alice');
			expect(limited.status).toBe(429);
			expect(limited.headers.get('Retry-After')).toBe('2');
			clock.mockReturnValue(start + 60_000);
			expect((await read('alice')).status).toBe(200);
			const stillLimited = await read('bob');
			expect(stillLimited.status).toBe(429);
			expect(stillLimited.headers.get('Retry-After')).toBe('59');
			expect(f.store.read).toHaveBeenCalledTimes(3);
		} finally {
			clock.mockRestore();
		}
	});

	it('separates request, commit, readback and acquire timings without exporting request data or SSE lifetimes', async () => {
		const metrics = new InMemoryMetricExporter(
			AggregationTemporality.DELTA
		);
		const meter = new MeterProvider({
			readers: [new PeriodicExportingMetricReader({ exporter: metrics })],
		});
		const spans = new InMemorySpanExporter();
		const tracer = new BasicTracerProvider({
			spanProcessors: [new SimpleSpanProcessor(spans)],
		});
		const telemetry = createHuntTelemetry(
			meter.getMeter('test'),
			tracer.getTracer('test')
		);
		const failure = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const f = await fixture('/puzzlehunt', { telemetry });
			const connect = vi.fn(async () => ({
				release() {},
				async query() {
					return { rows: [] };
				},
			}));
			const pool = telemetry.observePool({ connect });
			f.store.readUpdates.mockImplementation(async () => {
				(await pool.connect()).release();
				return { type: 'snapshot', snapshot };
			});
			const commandId = '00000000-0000-4000-8000-000000000002';
			const response = await fetch(`${f.url}/commands?since=0`, {
				method: 'POST',
				headers: {
					Authorization: 'Bearer fixture-secret',
					'Content-Type': 'application/json',
				},
				body: JSON.stringify({
					commandId,
					command: {
						type: 'set-property',
						nodeId,
						property: 'answer',
						value: 'private answer',
					},
				}),
			});
			expect(response.status).toBe(200);
			const dbError = Object.assign(new Error('private db detail'), {
				code: 'ECONNRESET',
			});
			connect.mockRejectedValueOnce(dbError);
			const failed = await fetch(`${f.url}?since=1`);
			expect(failed.status).toBe(500);
			expect(f.onError.mock.calls[0][0]).toBe(dbError);
			expect(failure).toHaveBeenCalledBefore(f.onError);
			expect(await failed.json()).toEqual({
				error: {
					code: 'internal-error',
					message: 'The puzzlehunt request could not be completed.',
				},
			});
			expect(
				failure.mock.calls.map(([line]) => JSON.parse(line))
			).toMatchObject([
				{
					event: 'http.request.failed',
					reason: 'unexpected_error',
					status: 500,
					error: { code: 'ECONNRESET' },
				},
				{
					event: 'hunt.request.failed',
					operation: 'read_delta',
					status: 500,
					traceId: expect.stringMatching(/^[0-9a-f]{32}$/),
				},
			]);

			expect(
				(await fetch(`${f.url}/changes`, { method: 'HEAD' })).status
			).toBe(200);
			const stream = await fetch(`${f.url}/changes`);
			f.disconnect();
			await stream.text();
			await meter.forceFlush();
			await tracer.forceFlush();
			const exported = metrics
				.getMetrics()
				.flatMap((batch) =>
					batch.scopeMetrics.flatMap((scope) => scope.metrics)
				);
			const points = (name: string) =>
				exported.find((m) => m.descriptor.name === name)?.dataPoints;
			expect(points('belle.hunt.request.duration')).toHaveLength(2);
			expect(points('belle.hunt.request.duration')).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						attributes: {
							operation: 'submit_command',
							status: 200,
						},
						value: expect.objectContaining({ count: 1 }),
					}),
					expect.objectContaining({
						attributes: { operation: 'read_delta', status: 500 },
						value: expect.objectContaining({ count: 1 }),
					}),
				])
			);
			expect(
				points('belle.db.pool.acquire.duration')?.map(
					(p) => p.attributes
				)
			).toEqual(
				expect.arrayContaining([
					{ operation: 'submit_command', outcome: 'ok' },
					{ operation: 'read_delta', outcome: 'error' },
				])
			);
			expect(points('belle.hunt.stream.active')).toMatchObject([
				{ value: 0 },
			]);
			expect(points('belle.hunt.stream.ends')).toMatchObject([
				{ attributes: { reason: 'feed_closed' }, value: 1 },
			]);

			const finished = spans.getFinishedSpans();
			const command = finished.find((s) => s.name === 'submit_command')!;
			const children = finished.filter(
				(s) =>
					s.parentSpanContext?.spanId === command.spanContext().spanId
			);
			expect(children.map((s) => s.name).sort()).toEqual([
				'command.commit',
				'command.readback',
				'guild.authorize',
			]);
			const readback = children.find(
				(s) => s.name === 'command.readback'
			)!;
			expect(
				finished.some(
					(s) =>
						s.name === 'db.pool.acquire' &&
						s.parentSpanContext?.spanId ===
							readback.spanContext().spanId
				)
			).toBe(true);
			const output = JSON.stringify([
				exported,
				finished.map((s) => [s.name, s.attributes, s.events, s.status]),
				failure.mock.calls,
			]);
			for (const secret of [
				'fixture-secret',
				'private answer',
				'private db detail',
				commandId,
				huntId,
				nodeId,
			]) {
				expect(output).not.toContain(secret);
			}
		} finally {
			failure.mockRestore();
			await Promise.all([meter.shutdown(), tracer.shutdown()]);
		}
	});

	it('returns 429 with Retry-After before processing a throttled command', async () => {
		const f = await fixture();
		f.authorize.mockRejectedValueOnce(new DiscordRateLimitError('5'));
		const response = await fetch(`${f.url}/commands`, { method: 'POST' });
		expect(response.status).toBe(429);
		expect(response.headers.get('Retry-After')).toBe('5');
		expect(f.store.submit).not.toHaveBeenCalled();
	});

	it('rejects an over-quota delta GET even while an identical read is pending', async () => {
		const f = await fixture(undefined, undefined, 1);
		let release!: () => void;
		const gate = new Promise<void>((done) => (release = done));
		f.store.readUpdates.mockImplementation(async () => {
			await gate;
			return { type: 'snapshot', snapshot };
		});
		const url = `${f.url}?since=1`;
		const first = fetch(url);
		try {
			await vi.waitFor(() =>
				expect(f.store.readUpdates).toHaveBeenCalledOnce()
			);
			expect((await fetch(url)).status).toBe(429);
			expect(f.authorize).toHaveBeenCalledTimes(2);
			expect(f.store.readUpdates).toHaveBeenCalledOnce();
		} finally {
			release();
		}
		expect((await first).status).toBe(200);
	});

	it('resolves active hunts before UUID routes and scopes full reads', async () => {
		const f = await fixture();
		expect(
			await (await fetch(f.url.replace(huntId, 'active'))).json()
		).toEqual(snapshot);
		expect(f.store.readActive).toHaveBeenCalledExactlyOnceWith('guild');
		expect(await (await fetch(f.url)).json()).toEqual(snapshot);
		expect(f.store.read).toHaveBeenCalledExactlyOnceWith({
			huntId,
			guildId: 'guild',
		});
	});

	it('mounts alongside bot routes on one HTTP server without changing authorization', async () => {
		const f = await fixture('/documents');
		const origin = new URL(f.url).origin;
		expect(await (await fetch(`${origin}/bot-health`)).json()).toEqual({
			bot: true,
		});
		expect(f.authorize).not.toHaveBeenCalled();
		expect(
			await (
				await fetch(f.url, {
					headers: { Authorization: 'Bearer test' },
				})
			).json()
		).toEqual(snapshot);
		expect(f.authorize).toHaveBeenCalledExactlyOnceWith(
			'Bearer test',
			'guild'
		);
		expect(f.store.read).toHaveBeenCalledExactlyOnceWith({
			huntId,
			guildId: 'guild',
		});
	});

	it.each([
		['', 'PUT', 'GET, HEAD, POST'],
		['active', 'POST', 'GET, HEAD, PUT'],
		[huntId, 'POST', 'GET, HEAD'],
		[`${huntId}/changes`, 'POST', 'GET, HEAD'],
		[`${huntId}/commands`, 'GET', 'POST'],
	])('retains the allowed methods for %s', async (path, method, allow) => {
		const f = await fixture();
		const response = await fetch(f.url.replace(huntId, path), { method });
		expect(response.status).toBe(405);
		expect(response.headers.get('allow')).toBe(allow);
		expect(f.authorize).toHaveBeenCalledOnce();
		expect(f.store.read).not.toHaveBeenCalled();
		expect(f.store.readActive).not.toHaveBeenCalled();
		expect(f.store.submit).not.toHaveBeenCalled();
		expect(f.store.create).not.toHaveBeenCalled();
		expect(f.store.selectActive).not.toHaveBeenCalled();
		expect(f.store.list).not.toHaveBeenCalled();
		expect(f.changes.subscribe).not.toHaveBeenCalled();
	});

	it('exposes guild-scoped creation, listing, and selection behind existing authorization', async () => {
		const f = await fixture('/documents');
		const collection = f.url.replace(`/${huntId}`, '');
		const request = {
			name: 'Next hunt',
			configuration: { googleFolderId: 'folder' },
		};
		const headers = {
			Authorization: 'Bearer test',
			'Content-Type': 'application/json',
		};
		const created = await fetch(collection, {
			method: 'POST',
			headers,
			body: JSON.stringify(request),
		});
		expect(created.status).toBe(201);
		expect(await created.json()).toEqual(snapshot);
		expect(f.store.create).toHaveBeenCalledExactlyOnceWith(
			'guild',
			request
		);
		const listed = await fetch(collection, { headers });
		expect(listed.status).toBe(200);
		expect(await listed.json()).toEqual({
			guildId: 'guild',
			hunts: [{ huntId, name: 'Hunt', active: true }],
		});
		expect(f.store.list).toHaveBeenCalledExactlyOnceWith('guild');
		const selected = await fetch(`${collection}/active`, {
			method: 'PUT',
			headers,
			body: JSON.stringify({ huntId }),
		});
		expect(selected.status).toBe(200);
		expect(await selected.json()).toEqual(snapshot);
		expect(f.store.selectActive).toHaveBeenCalledExactlyOnceWith({
			guildId: 'guild',
			huntId,
		});
		expect(f.authorize.mock.calls).toEqual([
			['Bearer test', 'guild'],
			['Bearer test', 'guild'],
			['Bearer test', 'guild'],
		]);
	});

	it.each([
		['POST', ''],
		['PUT', '/active'],
	] as const)(
		'authorizes %s lifecycle writes before body parsing',
		async (method, path) => {
			const f = await fixture();
			f.authorize.mockRejectedValueOnce(
				new HuntCommandError('forbidden', 'Not a guild member.')
			);
			const response = await fetch(f.url.replace(`/${huntId}`, path), {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: '{',
			});
			expect(response.status).toBe(403);
			expect(f.store.create).not.toHaveBeenCalled();
			expect(f.store.selectActive).not.toHaveBeenCalled();
		}
	);

	it.each([
		['POST', '', { name: 'New', guildId: 'foreign' }],
		['POST', '', { name: ' ' }],
		['PUT', '/active', { huntId: 'invalid' }],
		['PUT', '/active', { huntId, guildId: 'foreign' }],
	] as const)(
		'rejects invalid %s lifecycle intent %#',
		async (method, path, body) => {
			const f = await fixture();
			const response = await fetch(f.url.replace(`/${huntId}`, path), {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
			});
			expect(response.status).toBe(400);
			expect(f.store.create).not.toHaveBeenCalled();
			expect(f.store.selectActive).not.toHaveBeenCalled();
		}
	);

	it.each([
		['POST', '', 'text/plain', '{"name":"New"}', 415],
		['PUT', '/active', 'text/plain', JSON.stringify({ huntId }), 415],
		['POST', '', 'application/json', '{', 400],
		['PUT', '/active', 'application/json', '{', 400],
	] as const)(
		'rejects malformed or unsupported %s lifecycle bodies %#',
		async (method, path, contentType, body, status) => {
			const f = await fixture();
			const response = await fetch(f.url.replace(`/${huntId}`, path), {
				method,
				headers: { 'Content-Type': contentType },
				body,
			});
			expect(response.status).toBe(status);
			expect(await response.json()).toMatchObject({
				error: { code: 'invalid-command' },
			});
			expect(f.store.create).not.toHaveBeenCalled();
			expect(f.store.selectActive).not.toHaveBeenCalled();
		}
	);

	it('returns a scoped 404 on selection failure and allows authenticated PUT preflight', async () => {
		const f = await fixture();
		const active = f.url.replace(huntId, 'active');
		f.store.selectActive.mockRejectedValueOnce(
			new HuntCommandError('not-found', 'Hunt not found in this guild.')
		);
		const rejected = await fetch(active, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ huntId }),
		});
		expect(rejected.status).toBe(404);
		expect(await rejected.json()).toEqual({
			error: {
				code: 'not-found',
				message: 'Hunt not found in this guild.',
			},
		});
		const preflight = await fetch(active, {
			method: 'OPTIONS',
			headers: {
				Origin: 'https://allowed.test',
				'Access-Control-Request-Method': 'PUT',
			},
		});
		expect(preflight.status).toBe(204);
		expect(preflight.headers.get('access-control-allow-methods')).toContain(
			'PUT'
		);
	});

	it('authorizes commands before parsing invalid JSON', async () => {
		const f = await fixture();
		f.authorize.mockRejectedValueOnce(
			new HuntCommandError('unauthorized', 'Expired.')
		);
		const response = await fetch(`${f.url}/commands`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: '{',
		});
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toBe(
			'Bearer, Service'
		);
		expect(f.store.submit).not.toHaveBeenCalled();
	});

	it.each([
		['text/plain', 'command', 415],
		['application/json', '{', 400],
	] as const)(
		'rejects invalid %s command bodies',
		async (contentType, body, status) => {
			const f = await fixture();
			const response = await fetch(`${f.url}/commands`, {
				method: 'POST',
				headers: { 'Content-Type': contentType },
				body,
			});
			expect(response.status).toBe(status);
			expect(await response.json()).toMatchObject({
				error: { code: 'invalid-command' },
			});
			expect(f.store.submit).not.toHaveBeenCalled();
		}
	);

	it.each<HuntCommand>([
		{
			type: 'add',
			nodes: [{ id: nodeId, type: 'round', name: 'Root', url: '' }],
		},
		{ type: 'move', nodeId },
		{
			type: 'update-configuration',
			configuration: {
				loggingChannelIds: {
					puzzleAdd: snowflake('add'),
					puzzleSolve: snowflake('solve'),
					puzzleStatusUpdate: snowflake('status'),
				},
			},
		},
	])(
		'forwards the neutral $type command to the authoritative store',
		async (command) => {
			const f = await fixture();
			const request = {
				commandId: '00000000-0000-4000-8000-000000000002',
				command,
			};
			const response = await fetch(`${f.url}/commands?since=0`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(request),
			});
			expect(response.status).toBe(200);
			expect(f.store.submit).toHaveBeenCalledExactlyOnceWith(
				{ huntId, guildId: 'guild' },
				request
			);
			expect(await response.json()).toEqual({
				receipt: { commandId: request.commandId, committedRevision: 1 },
				replayed: false,
				update: { type: 'snapshot', snapshot },
			});
		}
	);

	it.each([
		{ command: { type: 'move', nodeId, parentId: null } },
		{
			command: {
				type: 'add',
				nodes: [
					{
						id: nodeId,
						type: 'round',
						name: 'Root',
						url: '',
						parentId: null,
					},
				],
			},
		},
		{
			command: {
				type: 'update-configuration',
				configuration: { guildId: 'other' },
			},
		},
		{
			command: {
				type: 'set-property',
				nodeId,
				property: 'discord',
				value: null,
			},
		},
		{ command: { type: 'complete-work', durableTaskId: nodeId } },
		{
			durableTaskId: nodeId,
			command: {
				type: 'set-property',
				nodeId,
				property: 'sheetId',
				value: 'sheet',
			},
		},
	])(
		'rejects legacy roots, invalid configuration, and worker writes before submission (%#)',
		async (request) => {
			const f = await fixture();
			const response = await fetch(`${f.url}/commands?since=0`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					commandId: '00000000-0000-4000-8000-000000000002',
					...request,
				}),
			});
			expect(response.status).toBe(400);
			expect(await response.json()).toMatchObject({
				error: { code: 'invalid-command' },
			});
			expect(f.store.submit).not.toHaveBeenCalled();
			expect(f.store.readUpdates).not.toHaveBeenCalled();
		}
	);

	it('never reports a post-commit state read failure as a definitive command rejection', async () => {
		const f = await fixture();
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		cleanups.push(() => log.mockRestore());
		const cause = new HuntCommandError(
			'not-found',
			'Read failed after commit.'
		);
		f.store.readUpdates.mockRejectedValueOnce(cause);
		const response = await fetch(`${f.url}/commands?since=0`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				commandId: '00000000-0000-4000-8000-000000000002',
				command: { type: 'add', nodes: [] },
			}),
		});
		expect(f.store.submit).toHaveBeenCalledOnce();
		expect(response.status).toBe(500);
		expect(await response.json()).toMatchObject({
			error: { code: 'internal-error' },
		});
		expect(f.onError).toHaveBeenCalledWith(
			expect.objectContaining({ cause })
		);
		const records = log.mock.calls.map(([line]) => JSON.parse(line));
		const record = records.find(
			({ event }) => event === 'hunt.command.committed_response_failed'
		);
		expect(record).toMatchObject({ replayed: false });
		expect(JSON.stringify(record)).not.toContain(cause.message);
		expect(JSON.stringify(record)).not.toContain(
			'00000000-0000-4000-8000-000000000002'
		);
	});

	it('does not report a committed response when submission itself fails', async () => {
		const f = await fixture();
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		cleanups.push(() => log.mockRestore());
		f.store.submit.mockRejectedValueOnce(
			new Error('Commit did not return a receipt.')
		);
		const response = await fetch(`${f.url}/commands?since=0`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				commandId: '00000000-0000-4000-8000-000000000002',
				command: { type: 'add', nodes: [] },
			}),
		});
		expect(response.status).toBe(500);
		expect(f.store.readUpdates).not.toHaveBeenCalled();
		expect(log).not.toHaveBeenCalledWith(
			expect.stringContaining('hunt.command.committed_response_failed')
		);
	});

	it('closes a backed-up transport instead of retaining an unbounded hint queue', async () => {
		const f = await fixture();
		const response = await fetch(`${f.url}/changes`, {
			signal: f.controller.signal,
		});
		for (
			let revision = 2;
			revision <= 10000 && f.listeners.size > 0;
			revision++
		) {
			for (const listener of f.listeners) {
				listener.revision(revision);
			}
		}
		expect(f.listeners.size).toBe(0);
		expect(await response.text()).toContain('event: revision');
	});

	it('registers before reading baseline and coalesces hints received during that read', async () => {
		const f = await fixture();
		f.store.readRevision.mockImplementationOnce(async () => {
			expect(f.listeners.size).toBe(1);
			for (const listener of f.listeners) {
				listener.revision(2);
				listener.revision(4);
			}
			return 1;
		});
		const response = await fetch(`${f.url}/changes`, {
			headers: { Authorization: 'Bearer test' },
			signal: f.controller.signal,
		});
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toContain(
			'text/event-stream'
		);
		expect(response.headers.get('cache-control')).toBe(
			'no-store, no-transform'
		);
		const reader = response.body!.getReader();
		const first = new TextDecoder().decode((await reader.read()).value);
		expect(first).toBe(
			`event: revision\ndata: ${JSON.stringify({
				huntId,
				revision: 4,
			})}\n\n`
		);
		for (const listener of f.listeners) {
			listener.revision(5);
		}
		expect(new TextDecoder().decode((await reader.read()).value)).toContain(
			'"revision":5'
		);
		f.disconnect();
		expect((await reader.read()).done).toBe(true);
		expect(f.listeners.size).toBe(0);
		expect(f.authorize).toHaveBeenCalledWith('Bearer test', 'guild');
	});

	it('returns JSON 503 before headers if the listener is unavailable', async () => {
		const failure = vi.spyOn(console, 'error').mockImplementation(() => {});
		cleanups.push(() => failure.mockRestore());
		const f = await fixture();
		vi.mocked(f.changes.subscribe).mockImplementationOnce(() => {
			throw new HuntChangesUnavailableError();
		});
		const response = await fetch(`${f.url}/changes`);
		expect(response.status).toBe(503);
		expect(response.headers.get('retry-after')).toBe('30');
		expect(response.headers.get('content-type')).toContain(
			'application/json'
		);
		expect(f.store.readRevision).not.toHaveBeenCalled();
		expect(failure).toHaveBeenCalledOnce();
		expect(JSON.parse(failure.mock.calls[0][0])).toMatchObject({
			event: 'http.request.failed',
			reason: 'feed_unavailable',
			status: 503,
		});
		expect(f.onError).not.toHaveBeenCalled();
	});

	it('returns 503 if listening is lost during baseline and does not leak subscriptions on 404', async () => {
		const failure = vi.spyOn(console, 'error').mockImplementation(() => {});
		cleanups.push(() => failure.mockRestore());
		const f = await fixture();
		f.store.readRevision.mockImplementationOnce(async () => {
			f.disconnect();
			return 1;
		});
		const response = await fetch(`${f.url}/changes`);
		expect(response.status).toBe(503);
		expect(response.headers.get('retry-after')).toBe('30');
		f.store.readRevision.mockRejectedValueOnce(
			new HuntCommandError('not-found', 'Missing.')
		);
		expect((await fetch(`${f.url}/changes`)).status).toBe(404);
		expect(f.listeners.size).toBe(0);
		expect(failure).toHaveBeenCalledOnce();
	});

	it('passes the original error to onError after SSE headers without replacing the response', async () => {
		const error = new Error('private stream detail');
		const failure = vi.spyOn(console, 'error').mockImplementation(() => {});
		cleanups.push(() => failure.mockRestore());
		const f = await fixture(undefined, {
			telemetry: {
				...noopHuntTelemetry,
				openStream() {
					throw error;
				},
			},
		});
		const response = await fetch(`${f.url}/changes`);
		expect(response.status).toBe(200);
		expect(await response.text()).toBe('');
		expect(f.onError).toHaveBeenCalledExactlyOnceWith(error);
		expect(JSON.parse(failure.mock.calls[0][0])).toMatchObject({
			event: 'http.request.failed',
			reason: 'after_headers',
			status: 200,
		});
		expect(failure).toHaveBeenCalledBefore(f.onError);
	});

	it('authorizes scope and origin before subscribing and releases aborted streams', async () => {
		const f = await fixture();
		f.authorize.mockRejectedValueOnce(
			new HuntCommandError('forbidden', 'Membership.')
		);
		expect((await fetch(`${f.url}/changes`)).status).toBe(403);
		expect(
			(
				await fetch(`${f.url}/changes`, {
					headers: { Origin: 'https://denied.test' },
				})
			).status
		).toBe(403);
		expect(f.changes.subscribe).not.toHaveBeenCalled();
		await fetch(`${f.url}/changes`, { signal: f.controller.signal });
		f.controller.abort();
		await vi.waitFor(() => expect(f.listeners.size).toBe(0));
	});

	it('passes read cursors separately from command intent and rejects invalid cursors before submitting', async () => {
		const f = await fixture();
		expect((await fetch(`${f.url}?since=0`)).status).toBe(200);
		expect(f.store.readUpdates).toHaveBeenCalledWith(
			{ huntId, guildId: 'guild' },
			0
		);
		const request = {
			commandId: '00000000-0000-4000-8000-000000000002',
			command: { type: 'add', nodes: [] },
		};
		expect(
			(
				await fetch(`${f.url}/commands?since=0`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(request),
				})
			).status
		).toBe(200);
		expect(f.store.submit).toHaveBeenCalledWith(
			{ huntId, guildId: 'guild' },
			request
		);
		expect(
			(
				await fetch(`${f.url}/commands?since=-1`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(request),
				})
			).status
		).toBe(400);
		expect(f.store.submit).toHaveBeenCalledOnce();
	});
});
