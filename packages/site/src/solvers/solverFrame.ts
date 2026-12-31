import type { PreparedSolverWorker } from './client';
import type { SolverRequest, SolverResponse } from './protocol';
import * as handshake from './solverFrameProtocol';

interface FrameWorker extends PreparedSolverWorker {
	hostLost(): void;
}

const unavailable = 'The solver worker is no longer available.';

function prepareInFrame(host: Window, onClose: () => void): FrameWorker {
	const { port1: port, port2 } = new MessageChannel();
	let callback: ((response: SolverResponse) => void) | undefined;
	let failure: string | undefined;
	let disposing = false;
	let closed = false;
	let timer: number | undefined;
	const send = (request: SolverRequest) => port.postMessage(request);
	const close = () => {
		if (closed) {
			return;
		}
		closed = true;
		window.clearTimeout(timer);
		callback = undefined;
		port.onmessage = port.onmessageerror = null;
		port.close();
		onClose();
	};
	const dispose = () => {
		if (disposing || closed) {
			return;
		}
		disposing = true;
		callback = undefined;
		send({ type: 'dispose' });
		// Normally the host acknowledges after Emscripten's threads stop.
		// Bound teardown in case the frame or its port has gone away.
		timer = window.setTimeout(close, 6_000);
	};
	const fail = (message: string) => {
		const notify = callback;
		failure = message;
		dispose();
		notify?.({ type: 'error', message });
	};
	port.onmessage = ({ data }: MessageEvent<SolverResponse>) => {
		if (data.type === 'disposed') {
			hostLost();
		} else if (!disposing) {
			const notify = callback;
			if (data.type === 'error') {
				failure = data.message;
				dispose();
			}
			notify?.(data);
		}
	};
	port.onmessageerror = () => fail('Cannot read the solver response.');
	function hostLost() {
		const notify = callback;
		close();
		notify?.({ type: 'error', message: unavailable });
	}
	try {
		host.postMessage(handshake.prepare, window.location.origin, [port2]);
	} catch (error) {
		port2.close();
		port.close();
		throw error;
	}
	return {
		start(puzzleType, text, onResponse, gridType) {
			if (failure || closed || disposing || callback) {
				throw new Error(failure || unavailable);
			}
			callback = onResponse;
			send({ type: 'start', puzzleType, text, gridType });
			return {
				next() {
					if (disposing || closed) {
						throw new Error(unavailable);
					}
					send({ type: 'next' });
				},
				dispose,
			};
		},
		dispose,
		hostLost,
	};
}

/**
 * Opens a hidden same-origin frame and asks whether it can host Z3's worker
 * while the solver UI stays in the current document. The probe does not load Z3.
 *
 * On success, each call to `prepare()` creates a worker in that frame with
 * its own MessagePort. If the probe fails, times out, or is aborted, this
 * resolves to `null`; the caller decides whether to navigate to the fallback.
 * Aborting after connection disposes the workers and removes the frame.
 */
export function connectSolverFrame(
	signal: AbortSignal
): Promise<{ prepare: () => PreparedSolverWorker } | null> {
	if (signal.aborted || typeof MessageChannel !== 'function') {
		return Promise.resolve(null);
	}
	return new Promise((resolve) => {
		const frame = document.createElement('iframe');
		frame.hidden = true;
		frame.title = 'Solver worker host';
		frame.src = '/solver-host.html';
		const origin = window.location.origin;
		const workers = new Set<FrameWorker>();
		let probing = false;
		let connected = false;
		let stopped = false;
		const timer = window.setTimeout(() => stop(), 3_000);
		const endProbe = () => {
			window.clearTimeout(timer);
			window.removeEventListener('message', onMessage);
		};
		const prepare = (): PreparedSolverWorker => {
			if (stopped || !frame.contentWindow) {
				throw new Error(unavailable);
			}
			const worker: FrameWorker = prepareInFrame(
				frame.contentWindow,
				() => {
					workers.delete(worker);
					if (stopped && workers.size === 0) {
						frame.remove();
					}
				}
			);
			workers.add(worker);
			return worker;
		};
		const onMessage = (event: MessageEvent) => {
			if (
				!probing ||
				event.origin !== origin ||
				event.source !== frame.contentWindow
			) {
				return;
			}
			if (event.data === handshake.unsupported) {
				stop();
			} else if (event.data === handshake.supported) {
				connected = true;
				endProbe();
				resolve({ prepare });
			}
		};
		const stop = (hostLost = false) => {
			if (stopped) {
				return;
			}
			stopped = true;
			endProbe();
			frame.onload = frame.onerror = null;
			signal.removeEventListener('abort', onAbort);
			window.removeEventListener('pagehide', onHide);
			for (const worker of workers) {
				if (hostLost) {
					worker.hostLost();
				} else {
					worker.dispose();
				}
			}
			if (!workers.size) {
				frame.remove();
			}
			if (!connected) {
				resolve(null);
			}
		};
		const onAbort = () => stop();
		const onHide = (event: PageTransitionEvent) => {
			if (event.persisted) {
				for (const worker of workers) {
					worker.dispose();
				}
			} else {
				stop();
			}
		};
		frame.onload = () => {
			// A navigation after connecting invalidates existing ports; it isn't
			// evidence that a different top-level isolation policy is needed.
			if (connected || !frame.contentWindow) {
				return stop(true);
			}
			try {
				probing = true;
				frame.contentWindow.postMessage(handshake.probe, origin);
			} catch {
				stop();
			}
		};
		frame.onerror = () => stop(true);
		signal.addEventListener('abort', onAbort);
		window.addEventListener('pagehide', onHide);
		window.addEventListener('message', onMessage);
		try {
			document.body.appendChild(frame);
		} catch {
			stop();
		}
	});
}
