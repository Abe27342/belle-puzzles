import moduleUrl from './solver.worker.ts?worker&url';
import bootstrapUrl from './bootstrap.js?url&no-inline';
import type { SolverRequest, SolverResponse } from './protocol';
import { formatSolverError } from './errors';
import type { GridType } from '@belle-puzzles/solver';

export interface SolverClient {
	next(): void;
	dispose(): void;
}

export interface PreparedSolverWorker {
	start(
		puzzleType: string,
		text: string,
		onResponse: (response: SolverResponse) => void,
		gridType?: GridType
	): SolverClient;
	dispose(): void;
}

export function prepareSolverWorker(
	onClose?: () => void
): PreparedSolverWorker {
	if (
		!window.crossOriginIsolated ||
		typeof SharedArrayBuffer === 'undefined'
	) {
		throw new Error(
			'This solver requires a browser with cross-origin isolation and SharedArrayBuffer support.'
		);
	}
	const worker = new Worker(bootstrapUrl);
	let cleanupTimeout: number | undefined;
	let ready = false;
	let disposed = false;
	let closed = false;
	let puzzleType: string | undefined;
	let startRequest: Extract<SolverRequest, { type: 'start' }> | undefined;
	let onResponse: ((response: SolverResponse) => void) | undefined;
	let failed = false;
	let failure: unknown;
	const send = (request: SolverRequest) => worker.postMessage(request);
	const close = () => {
		if (closed) {
			return;
		}
		closed = true;
		window.clearTimeout(cleanupTimeout);
		worker.terminate();
		onClose?.();
	};
	const dispose = () => {
		if (disposed || closed) {
			return;
		}
		disposed = true;
		// Terminating only the parent worker can leave Emscripten threads alive.
		// Prefer its acknowledgement, but don't retain a wedged worker forever.
		cleanupTimeout = window.setTimeout(close, 5_000);
		if (ready) {
			send({ type: 'dispose' });
		}
	};
	const failWhileIdle = (error: unknown) => {
		failed = true;
		failure = error;
		console.error(error);
	};
	worker.onmessage = ({ data }: MessageEvent<SolverResponse>) => {
		if (data.type === 'ready') {
			ready = true;
			if (disposed) {
				send({ type: 'dispose' });
			} else if (startRequest) {
				send(startRequest);
			}
		} else if (data.type === 'disposed') {
			close();
		} else if (disposed) {
			if (data.type === 'error') {
				console.error(
					formatSolverError(
						data.message,
						data.stage ?? 'cleanup',
						puzzleType
					)
				);
				close();
			}
		} else if (onResponse) {
			onResponse(
				data.type === 'error'
					? {
							...data,
							message: formatSolverError(
								data.message,
								data.stage ?? (ready ? 'solve' : 'runtime'),
								puzzleType
							),
					  }
					: data
			);
			if (!ready && data.type === 'error') {
				close();
			}
		} else {
			failWhileIdle(
				new Error(
					data.type === 'error'
						? data.message || 'Solver initialization failed.'
						: 'The idle solver worker returned an unexpected response.'
				)
			);
			if (ready) {
				dispose();
			} else {
				close();
			}
		}
	};
	worker.onerror = (event) => {
		if (!disposed) {
			if (onResponse) {
				if (ready) {
					console.log(event.error ?? event);
				}
				onResponse({
					type: 'error',
					message: formatSolverError(
						event,
						ready ? 'solve' : 'runtime',
						puzzleType
					),
				});
			} else {
				failWhileIdle(event.error ?? event);
			}
		} else {
			console.error(
				'Solver worker failed during cleanup:',
				event.message
			);
		}
		close();
	};
	try {
		worker.postMessage({
			moduleUrl: new URL(moduleUrl, window.location.href).href,
			z3AssetBase: new URL(
				import.meta.env.VITE_Z3_ASSET_BASE,
				window.location.href
			).href,
		});
	} catch (error) {
		close();
		throw error;
	}
	return {
		start(type, text, callback, gridType) {
			if (failed) {
				throw failure;
			}
			if (startRequest || disposed || closed) {
				throw new Error('The solver worker is no longer available.');
			}
			puzzleType = type;
			onResponse = callback;
			startRequest = { type: 'start', puzzleType, text, gridType };
			if (ready) {
				send(startRequest);
			}
			return {
				next() {
					if (disposed || closed || !ready) {
						throw new Error(
							'The solver session is no longer available.'
						);
					}
					send({ type: 'next' });
				},
				dispose,
			};
		},
		dispose,
	};
}

export function createSolverClient(
	puzzleType: string,
	text: string,
	onResponse: (response: SolverResponse) => void,
	gridType?: GridType
): SolverClient {
	return prepareSolverWorker().start(puzzleType, text, onResponse, gridType);
}
