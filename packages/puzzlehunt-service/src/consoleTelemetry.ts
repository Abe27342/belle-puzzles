import {
	AggregationTemporality,
	ConsoleMetricExporter,
	MeterProvider,
	PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import {
	BasicTracerProvider,
	BatchSpanProcessor,
	ConsoleSpanExporter,
	ParentBasedSampler,
	TraceIdRatioBasedSampler,
} from '@opentelemetry/sdk-trace-base';
import { createHuntTelemetry } from './telemetry.js';

/**
 * Both hosts export only to the console. Each 30-second metric export reports
 * counts and histograms for that interval and the current active-stream count.
 * Sampling selects 5% of root requests together with their child spans.
 * Shutdown flushes pending metrics and spans. SDK output is multiline, not JSON Lines.
 */
export function startConsoleTelemetry() {
	const metrics = new MeterProvider({
		readers: [
			new PeriodicExportingMetricReader({
				exporter: new ConsoleMetricExporter({
					temporalitySelector: () => AggregationTemporality.DELTA,
				}),
				exportIntervalMillis: 30000,
			}),
		],
	});
	const traces = new BasicTracerProvider({
		sampler: new ParentBasedSampler({
			root: new TraceIdRatioBasedSampler(0.05),
		}),
		spanProcessors: [new BatchSpanProcessor(new ConsoleSpanExporter())],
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
