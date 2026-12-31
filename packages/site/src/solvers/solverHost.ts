import type { PreparedSolverWorker, SolverClient } from './client';
import type { SolverRequest, SolverResponse } from './protocol';
import * as handshake from './solverFrameProtocol';

/**
 * Connects one port from the parent to one worker in this frame. Requests and
 * replies use that port for the worker's lifetime. The disposal acknowledgement
 * tells the parent it no longer needs to keep the frame alive for this worker.
 */
function hostWorker(port: MessagePort, sessions: Set<() => void>) {
	let disposed = false;
	let worker: PreparedSolverWorker | undefined;
	let workerClosed = false;
	let client: SolverClient | undefined;
	const send = (response: SolverResponse) => port.postMessage(response);
	const close = () => {
		send({ type: 'disposed' });
		port.close();
		sessions.delete(dispose);
	};
	const dispose = () => {
		if (disposed) {
			return;
		}
		disposed = true;
		port.onmessage = port.onmessageerror = null;
		if (worker && !workerClosed) {
			worker.dispose();
		} else {
			close();
		}
	};
	const fail = (error: unknown) => {
		if (disposed) {
			return;
		}
		send({
			type: 'error',
			message:
				error instanceof Error
					? error.message
					: 'Solver worker failed.',
		});
		dispose();
	};
	sessions.add(dispose);
	// Don't fetch the solver client/catalog or create a worker during the probe.
	const loading = import('./client')
		.then(({ prepareSolverWorker }) => {
			if (!disposed) {
				worker = prepareSolverWorker(() => {
					workerClosed = true;
					if (disposed) {
						close();
					}
				});
			}
		})
		.catch(fail);
	port.onmessageerror = () => fail(new Error('Cannot read solver request.'));
	port.onmessage = async ({ data }: MessageEvent<SolverRequest>) => {
		if (data?.type === 'dispose') {
			dispose();
			return;
		}
		await loading;
		if (disposed) {
			return;
		}
		try {
			if (
				data?.type === 'start' &&
				typeof data.puzzleType === 'string' &&
				typeof data.text === 'string'
			) {
				client = worker.start(
					data.puzzleType,
					data.text,
					send,
					data.gridType
				);
			} else if (data?.type === 'next' && client) {
				client.next();
			} else {
				throw new Error('Invalid solver request.');
			}
		} catch (error) {
			fail(error);
		}
	};
}

/**
 * Implements the frame side of the handshake in `solver-host.html`. Only the
 * same-origin parent can probe this frame. A successful probe does not start
 * a worker; the parent requests one separately by transferring a MessagePort.
 *
 * On pagehide, the host disposes its workers. If the browser caches the page
 * for back/forward navigation, the host can accept new ports after restoration.
 */
export function installSolverHost(host: Window & typeof globalThis) {
	if (host === host.parent) {
		return;
	}
	const sessions = new Set<() => void>();
	const origin = host.location.origin;
	let connected = false;
	const onMessage = (event: MessageEvent) => {
		if (event.origin !== origin || event.source !== host.parent) {
			return;
		}
		if (event.data === handshake.probe) {
			connected =
				host.crossOriginIsolated === true &&
				typeof host.SharedArrayBuffer === 'function' &&
				typeof host.Worker === 'function' &&
				typeof host.MessageChannel === 'function';
			host.parent.postMessage(
				connected ? handshake.supported : handshake.unsupported,
				origin
			);
		} else if (
			connected &&
			event.data === handshake.prepare &&
			event.ports.length === 1
		) {
			hostWorker(event.ports[0], sessions);
		}
	};
	const onHide = (event: PageTransitionEvent) => {
		for (const dispose of sessions) {
			dispose();
		}
		if (!event.persisted) {
			host.removeEventListener('message', onMessage);
			host.removeEventListener('pagehide', onHide);
		}
	};
	host.addEventListener('message', onMessage);
	host.addEventListener('pagehide', onHide);
}

installSolverHost(window);
