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
	| 'hunt.read';
export type StreamEnd =
	| 'client_close'
	| 'rotation'
	| 'backpressure'
	| 'feed_closed'
	| 'error';

/** Instruments just the document service, even when it shares a process with the bot. */
export function createHuntTelemetry(meter: Meter, tracer: Tracer) {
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

	async function phase<T>(
		name: Phase | 'db.pool.acquire',
		work: () => Promise<T>
	): Promise<T> {
		const parent = current.getStore();
		if (!parent) return work();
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
		request(operation: Operation, res: Response, next: () => void) {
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
				if (status === 'aborted' || status >= 500)
					span.setStatus({ code: SpanStatusCode.ERROR });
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
		observePool(pool: HuntDatabasePool): HuntDatabasePool {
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
			return (reason: StreamEnd) => {
				active--;
				ended.add(1, { reason });
			};
		},
	};
}

export type HuntTelemetry = ReturnType<typeof createHuntTelemetry>;

export const noopHuntTelemetry: HuntTelemetry = {
	request: (_operation, _res, next) => next(),
	phase: async (_name, work) => work(),
	observePool: (pool) => pool,
	openStream: () => () => {},
};
