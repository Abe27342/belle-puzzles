import { AsyncLocalStorage } from 'node:async_hooks';
import {
	ROOT_CONTEXT,
	SpanKind,
	SpanStatusCode,
	trace,
	type Context,
	type Meter,
	type Tracer,
} from '@opentelemetry/api';
import type { Response } from 'express';
import { huntRejectionStatuses } from '@belle-puzzles/puzzlehunt-model/http';
import type { HuntDatabasePool } from '@belle-puzzles/puzzlehunt-model/postgres';
import { createServerLogger } from './server-log.js';

type Operation = 'read_delta' | 'read_snapshot' | 'submit_command';
type Phase =
	| 'guild.authorize'
	| 'command.commit'
	| 'command.readback'
	| 'hunt.read'
	| 'db.pool.acquire';
export type StreamEnd =
	| 'client_close'
	| 'rotation'
	| 'backpressure'
	/** The service lost its PostgreSQL listener or began to shut down. */
	| 'feed_closed'
	| 'error';

type RequestFields = {
	operation: Operation;
	status: number | 'aborted';
	durationMs: number;
	traceId: string;
};
const log = createServerLogger<{
	'hunt.request.failed': RequestFields;
	'hunt.request.aborted': RequestFields;
	'hunt.request.slow': RequestFields;
	'hunt.request.unexpected_status': RequestFields;
}>('hunt-api');
const expectedRejections = new Set([
	...Object.values(huntRejectionStatuses).flat(),
	429,
]);

export const metricNames = {
	request: 'belle.hunt.request.duration',
	phase: 'belle.hunt.phase.duration',
	acquire: 'belle.db.pool.acquire.duration',
	opened: 'belle.hunt.stream.opens',
	ended: 'belle.hunt.stream.ends',
	active: 'belle.hunt.stream.active',
} as const;

/** Use fixed labels for hunt telemetry. Do not include URLs, IDs, credentials or payloads. */
export interface HuntTelemetry {
	/**
	 * Runs `next` in the request span for a snapshot read, a delta read, or a command.
	 * The measurement starts before guild authorization. It ends when the server
	 * finishes the response or the connection closes. The metric groups durations
	 * by operation and response status.
	 */
	request(operation: Operation, res: Response, next: () => void): void;

	/**
	 * Runs `work` in a child span of the current request or phase. If there is no
	 * request span, `work` runs without a span. In both cases, the caller receives
	 * the result or error from `work`.
	 * A command has separate spans for the commit and the optional delta read.
	 * The read can fail even if the commit succeeded.
	 */
	phase<T>(name: Phase, work: () => Promise<T>): Promise<T>;

	/**
	 * Returns a pool that measures how long `connect()` takes. The measurement
	 * includes waiting for a connection or opening a new one. It excludes query
	 * execution. If there is no request span, the operation label is `other`.
	 * An SSE baseline read uses this label.
	 */
	observePool(pool: HuntDatabasePool): HuntDatabasePool;

	/**
	 * Call this method after the server sends the SSE headers. It adds the stream
	 * to the active count. When the stream ends, call the returned function
	 * exactly once. It removes the stream from the count and records why it ended.
	 * The request duration metric excludes SSE streams and their heartbeats.
	 */
	openStream(): (reason: StreamEnd) => void;
}

/** Creates telemetry for the document service only, even when the bot runs in the same process. */
export function createHuntTelemetry(
	meter: Meter,
	tracer: Tracer
): HuntTelemetry {
	const requests = meter.createHistogram(metricNames.request, {
		unit: 'ms',
	});
	const phases = meter.createHistogram(metricNames.phase, { unit: 'ms' });
	const acquire = meter.createHistogram(metricNames.acquire, {
		unit: 'ms',
	});
	const opened = meter.createCounter(metricNames.opened);
	const ended = meter.createCounter(metricNames.ended);
	let active = 0;
	meter
		.createObservableGauge(metricNames.active)
		.addCallback((result) => result.observe(active));
	const current = new AsyncLocalStorage<{
		operation: Operation;
		context: Context;
	}>();

	async function phase<T>(name: Phase, work: () => Promise<T>): Promise<T> {
		const parent = current.getStore();
		if (!parent) {
			return work();
		}
		const span = tracer.startSpan(name, {}, parent.context);
		const start = performance.now();
		let outcome = 'ok';
		try {
			return await current.run(
				{
					operation: parent.operation,
					context: trace.setSpan(parent.context, span),
				},
				work
			);
		} catch (error) {
			outcome = 'error';
			span.setStatus({ code: SpanStatusCode.ERROR });
			throw error;
		} finally {
			// Pool acquisition has its own histogram, including outside requests.
			if (name !== 'db.pool.acquire') {
				phases.record(performance.now() - start, {
					operation: parent.operation,
					phase: name,
					outcome,
				});
			}
			span.end();
		}
	}

	return {
		request(operation, res, next) {
			const start = performance.now();
			const span = tracer.startSpan(
				operation,
				{ kind: SpanKind.SERVER },
				ROOT_CONTEXT
			);
			const end = () => {
				res.off('close', end);
				res.off('finish', end);
				const status = res.writableFinished
					? res.statusCode
					: 'aborted';
				const duration = performance.now() - start;
				requests.record(duration, { operation, status });
				span.setAttribute('belle.response.status', status);
				const fields: RequestFields = {
					operation,
					status,
					traceId: span.spanContext().traceId,
					durationMs: Math.round(duration),
				};
				if (status === 'aborted' || status >= 500) {
					span.setStatus({ code: SpanStatusCode.ERROR });
				}
				if (status === 'aborted') {
					log('warn', 'hunt.request.aborted', fields);
				} else if (status >= 500) {
					log('error', 'hunt.request.failed', fields);
				} else if (status >= 400 && !expectedRejections.has(status)) {
					log('warn', 'hunt.request.unexpected_status', fields);
				} else if (duration >= 500) {
					log('warn', 'hunt.request.slow', fields);
				}
				span.end();
			};
			res.once('finish', end);
			res.once('close', end);
			current.run(
				{ operation, context: trace.setSpan(ROOT_CONTEXT, span) },
				next
			);
		},
		phase,
		observePool(pool) {
			return {
				connect: () =>
					phase('db.pool.acquire', async () => {
						const start = performance.now();
						let outcome = 'error';
						try {
							const connection = await pool.connect();
							outcome = 'ok';
							return connection;
						} finally {
							acquire.record(performance.now() - start, {
								operation:
									current.getStore()?.operation ?? 'other',
								outcome,
							});
						}
					}),
			};
		},
		openStream() {
			active++;
			opened.add(1);
			return (reason) => {
				active--;
				ended.add(1, { reason });
			};
		},
	};
}

export const noopHuntTelemetry: HuntTelemetry = {
	request: (_operation, _res, next) => next(),
	phase: async (_name, work) => work(),
	observePool: (pool) => pool,
	openStream: () => () => {},
};
