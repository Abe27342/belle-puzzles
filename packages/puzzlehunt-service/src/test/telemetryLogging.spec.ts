import { EventEmitter } from 'node:events';
import type { Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startTelemetryLogging } from '../telemetryLogging.js';

const interval = 5 * 60_000;

function response(statusCode: number, writableFinished = true) {
	return Object.assign(new EventEmitter(), {
		statusCode,
		writableFinished,
	}) as Response;
}

function capture(level: 'debug' | 'info' | 'warn' | 'error') {
	const spy = vi.spyOn(console, level).mockImplementation(() => {});
	return () =>
		spy.mock.calls.map((args) => {
			expect(args).toHaveLength(1);
			const [line] = args;
			expect(typeof line).toBe('string');
			expect(line).not.toMatch(/[\r\n]/);
			expect(Buffer.byteLength(line) + 1).toBeLessThanOrEqual(4096);
			return JSON.parse(line);
		});
}

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

describe('hunt telemetry logging', () => {
	it('summarizes only active delta series and flushes the last partial window', async () => {
		vi.stubEnv('BELLE_LOG_LEVEL', 'info');
		vi.useFakeTimers({
			toFake: ['setInterval', 'clearInterval', 'performance'],
		});
		const info = capture('info');
		const warn = capture('warn');
		const fail = capture('error');
		const { telemetry, shutdown } = startTelemetryLogging();
		try {
			await vi.advanceTimersByTimeAsync(interval);
			expect(info()).toEqual([]);
			const close = telemetry.openStream();
			const pool = telemetry.observePool({
				connect: async () => {
					throw new Error('private db detail');
				},
			});
			for (let i = 0; i < 2; i++) {
				const res = response(429);
				let phase!: Promise<unknown>;
				telemetry.request('read_delta', res, () => {
					phase = telemetry.phase('guild.authorize', () =>
						pool.connect()
					);
				});
				await expect(phase).rejects.toThrow('private db detail');
				vi.advanceTimersByTime(10);
				res.emit('finish');
			}
			await vi.advanceTimersByTimeAsync(interval - 21);
			expect(info()).toEqual([]);
			await vi.advanceTimersByTimeAsync(1);
			expect(info()).toHaveLength(4);
			expect(info()).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						event: 'hunt.requests.summary',
						status: 429,
						operation: 'read_delta',
						count: 2,
						meanMs: 10,
						maxMs: 10,
						windowMs: interval,
					}),
					expect.objectContaining({
						event: 'hunt.phases.summary',
						operation: 'read_delta',
						phase: 'guild.authorize',
						count: 2,
						outcome: 'error',
					}),
					expect.objectContaining({
						event: 'db.pool.acquire.summary',
						operation: 'read_delta',
						count: 2,
						outcome: 'error',
					}),
					expect.objectContaining({
						event: 'hunt.streams.summary',
						opened: 1,
						active: 1,
					}),
				])
			);
			await vi.advanceTimersByTimeAsync(interval);
			expect(info()).toHaveLength(4); // A stationary nonzero SSE gauge isn't news.
			vi.advanceTimersByTime(25);
			close('backpressure');
			expect(warn()).toEqual([]);
			expect(fail()).toEqual([]);
		} finally {
			await shutdown();
		}
		expect(info()).toHaveLength(5);
		expect(info().at(-1)).toMatchObject({
			event: 'hunt.streams.summary',
			opened: 0,
			active: 0,
			backpressure: 1,
			windowMs: 25,
		});
		expect(JSON.stringify(info())).not.toContain('private db detail');
	});

	it('reports slow, aborted and 5xx completions once with unsampled trace IDs', async () => {
		vi.stubEnv('BELLE_LOG_LEVEL', 'info');
		vi.useFakeTimers({
			toFake: ['performance', 'setInterval', 'clearInterval'],
		});
		capture('info');
		const warn = capture('warn');
		const fail = capture('error');
		const { telemetry, shutdown } = startTelemetryLogging();
		try {
			for (const [status, ms, finished] of [
				[403, 499, true],
				[403, 500, true],
				[418, 5, true],
				[200, 1, false],
				[500, 501, true],
			] as const) {
				const res = response(status, finished);
				telemetry.request('read_snapshot', res, () => {});
				vi.advanceTimersByTime(ms);
				if (finished) {
					res.emit('finish');
				}
				res.emit('close');
			}
			expect(warn()).toMatchObject([
				{ event: 'hunt.request.slow', status: 403, durationMs: 500 },
				{
					event: 'hunt.request.unexpected_status',
					status: 418,
					durationMs: 5,
				},
				{
					event: 'hunt.request.aborted',
					status: 'aborted',
					durationMs: 1,
				},
			]);
			expect(fail()).toMatchObject([
				{
					event: 'hunt.request.failed',
					status: 500,
					durationMs: 501,
				},
			]);
			const ids = [...warn(), ...fail()].map((record) => record.traceId);
			expect(new Set(ids).size).toBe(4);
			for (const id of ids) {
				expect(id).toMatch(/^(?!0{32}$)[0-9a-f]{32}$/);
			}
		} finally {
			await shutdown();
		}
	});

	it.each([
		{ level: 'debug', ratio: 1, count: 2 },
		{ level: 'debug', ratio: 0, count: 0 },
		{ level: 'info', ratio: 1, count: 0 },
	])(
		'emits $count correlated span records at $level with ratio $ratio',
		async ({ level, ratio, count }) => {
			vi.stubEnv('BELLE_LOG_LEVEL', level);
			const debug = capture('debug');
			const fail = capture('error');
			capture('info');
			const { telemetry, shutdown } = startTelemetryLogging({
				debugSampleRatio: ratio,
			});
			try {
				const res = response(503);
				let phase!: Promise<void>;
				telemetry.request('read_snapshot', res, () => {
					phase = telemetry.phase('hunt.read', async () => {});
				});
				await phase;
				res.emit('finish');
				expect(debug()).toHaveLength(count);
				if (count) {
					const [child, root] = debug();
					expect(child).toMatchObject({
						event: 'hunt.span',
						name: 'hunt.read',
						parentSpanId: root.spanId,
						traceId: root.traceId,
					});
					expect(root).toMatchObject({
						event: 'hunt.span',
						name: 'read_snapshot',
						failed: true,
						traceId: fail()[0].traceId,
					});
				}
			} finally {
				await shutdown();
			}
		}
	);
});
