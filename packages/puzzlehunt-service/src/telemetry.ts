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
import type { HuntDatabasePool } from '@belle-puzzles/puzzlehunt-model/postgres';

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
	const requests = meter.createHistogram('belle.hunt.request.duration', {
		unit: 'ms',
	});
	const acquire = meter.createHistogram('belle.db.pool.acquire.duration', {
		unit: 'ms',
	});
	const ended = meter.createCounter('belle.hunt.stream.ends');
	let active = 0;
	meter
		.createObservableGauge('belle.hunt.stream.active')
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
		try {
			return await current.run(
				{
					operation: parent.operation,
					context: trace.setSpan(parent.context, span),
				},
				work
			);
		} catch (error) {
			span.setStatus({ code: SpanStatusCode.ERROR });
			throw error;
		} finally {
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
				if (status === 'aborted' || status >= 500) {
					span.setStatus({ code: SpanStatusCode.ERROR });
				}
				// The warning includes a trace ID even if the sampler skips the trace.
				if (status === 'aborted' || status >= 400 || duration >= 500) {
					console.warn(
						JSON.stringify({
							event: 'hunt.request',
							time: new Date().toISOString(),
							traceId: span.spanContext().traceId,
							operation,
							status,
							durationMs: Math.round(duration),
						})
					);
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
