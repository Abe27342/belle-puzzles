import { SpanStatusCode } from '@opentelemetry/api';
import {
	AggregationTemporality,
	DataPointType,
	MeterProvider,
	PeriodicExportingMetricReader,
	type DataPoint,
	type Histogram,
	type MetricData,
	type PushMetricExporter,
	type ResourceMetrics,
} from '@opentelemetry/sdk-metrics';
import {
	BasicTracerProvider,
	ParentBasedSampler,
	TraceIdRatioBasedSampler,
	type SpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { createServerLogger, isDebugLogging } from './server-log.js';
import {
	createHuntTelemetry,
	metricNames,
	type HuntTelemetry,
	type StreamEnd,
} from './telemetry.js';

type Timing = {
	operation: string;
	count: number;
	meanMs?: number;
	maxMs?: number;
	windowMs: number;
};
const log = createServerLogger<{
	'hunt.requests.summary': Timing & { status: number | 'aborted' };
	'hunt.phases.summary': Timing & { phase: string; outcome: string };
	'db.pool.acquire.summary': Timing & { outcome: string };
	'hunt.streams.summary': Omit<Record<StreamEnd, number>, 'error'> & {
		errors: number;
		active: number;
		opened: number;
		windowMs: number;
	};
	'hunt.span': {
		name: string;
		traceId: string;
		spanId: string;
		parentSpanId?: string;
		durationMs: number;
		failed: boolean;
	};
}>('hunt-api');

function logTimingSummary(
	name: string,
	{ attributes, value }: DataPoint<Histogram>,
	windowMs: number
) {
	const { operation, status, phase, outcome } = attributes;
	if (typeof operation !== 'string' || value.count === 0) {
		return;
	}
	const timing: Timing = {
		operation,
		windowMs,
		count: value.count,
		meanMs:
			value.sum === undefined
				? undefined
				: Math.round(value.sum / value.count),
		maxMs: value.max === undefined ? undefined : Math.round(value.max),
	};
	if (
		name === metricNames.request &&
		(typeof status === 'number' || status === 'aborted')
	) {
		log('info', 'hunt.requests.summary', { ...timing, status });
	} else if (
		name === metricNames.phase &&
		typeof phase === 'string' &&
		typeof outcome === 'string'
	) {
		log('info', 'hunt.phases.summary', { ...timing, phase, outcome });
	} else if (name === metricNames.acquire && typeof outcome === 'string') {
		log('info', 'db.pool.acquire.summary', { ...timing, outcome });
	}
}

function logStreamSummary(metrics: MetricData[], windowMs: number) {
	const streamEnds: Record<StreamEnd, number> = {
		client_close: 0,
		rotation: 0,
		backpressure: 0,
		feed_closed: 0,
		error: 0,
	};
	let opened = 0;
	let ended = 0;
	let active = 0;
	for (const metric of metrics) {
		const name = metric.descriptor.name;
		if (
			name === metricNames.opened &&
			metric.dataPointType === DataPointType.SUM
		) {
			for (const { value } of metric.dataPoints) {
				opened += value;
			}
		} else if (
			name === metricNames.ended &&
			metric.dataPointType === DataPointType.SUM
		) {
			for (const {
				attributes: { reason },
				value,
			} of metric.dataPoints) {
				if (
					typeof reason === 'string' &&
					Object.hasOwn(streamEnds, reason)
				) {
					streamEnds[reason as StreamEnd] += value;
					ended += value;
				}
			}
		} else if (
			name === metricNames.active &&
			metric.dataPointType === DataPointType.GAUGE
		) {
			active = metric.dataPoints[0]?.value ?? 0;
		}
	}
	// The observable gauge alone is not activity (even when nonzero).
	if (opened || ended) {
		const { error: errors, ...ends } = streamEnds;
		log('info', 'hunt.streams.summary', {
			...ends,
			errors,
			opened,
			active,
			windowMs,
		});
	}
}

function logMetricSummaries(batch: ResourceMetrics, windowMs: number) {
	const metrics = batch.scopeMetrics.flatMap((scope) => scope.metrics);
	for (const metric of metrics) {
		if (metric.dataPointType === DataPointType.HISTOGRAM) {
			for (const point of metric.dataPoints) {
				logTimingSummary(metric.descriptor.name, point, windowMs);
			}
		}
	}
	logStreamSummary(metrics, windowMs);
}

function summaryExporter(): PushMetricExporter {
	let start = performance.now();
	return {
		selectAggregationTemporality: () => AggregationTemporality.DELTA,
		export(metrics, done) {
			const now = performance.now();
			logMetricSummaries(metrics, Math.round(now - start));
			start = now;
			done({ code: 0 });
		},
		async forceFlush() {},
		async shutdown() {},
	};
}

const debugSpans: SpanProcessor = {
	onStart() {},
	onEnd(span) {
		const { traceId, spanId } = span.spanContext();
		const [seconds, nanos] = span.duration;
		log('debug', 'hunt.span', {
			name: span.name,
			traceId,
			spanId,
			parentSpanId: span.parentSpanContext?.spanId,
			durationMs: Math.round(seconds * 1000 + nanos / 1e6),
			failed: span.status.code === SpanStatusCode.ERROR,
		});
	},
	async forceFlush() {},
	async shutdown() {},
};

export interface TelemetryLogging {
	readonly telemetry: HuntTelemetry;
	shutdown(): Promise<void>;
}

/** Export only active delta series, every five minutes and at shutdown. */
export function startTelemetryLogging({
	debugSampleRatio = 0.05,
} = {}): TelemetryLogging {
	const metrics = new MeterProvider({
		readers: [
			new PeriodicExportingMetricReader({
				exporter: summaryExporter(),
				exportIntervalMillis: 5 * 60_000,
			}),
		],
	});
	const traces = new BasicTracerProvider({
		sampler: new ParentBasedSampler({
			root: new TraceIdRatioBasedSampler(
				isDebugLogging() ? debugSampleRatio : 0
			),
		}),
		spanProcessors: [debugSpans],
	});
	const name = '@belle-puzzles/puzzlehunt-service';
	return {
		telemetry: createHuntTelemetry(
			metrics.getMeter(name),
			traces.getTracer(name)
		),
		async shutdown() {
			await Promise.all([metrics.shutdown(), traces.shutdown()]);
		},
	};
}
