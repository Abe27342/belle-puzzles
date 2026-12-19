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
 * The standalone and combined hosts write telemetry only to the console.
 * Every 30 seconds, the exporter reports counts and histograms for that interval.
 * It also reports how many streams are open at that moment.
 * The sampler selects about 5% of requests. Each selected trace includes its child spans.
 * At shutdown, the exporters write the remaining metrics and spans.
 * A console record can contain several lines. The exporters do not use the JSON Lines format.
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
