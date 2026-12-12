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
