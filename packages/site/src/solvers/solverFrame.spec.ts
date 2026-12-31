import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { connectSolverFrame } from './solverFrame';
import * as handshake from './solverFrameProtocol';
import { installSolverHost } from './solverHost';
import type { SolverResponse } from './protocol';
import type { GridType } from '@belle-puzzles/solver';

const { prepareSolverWorker } = vi.hoisted(() => ({
	prepareSolverWorker: vi.fn(),
}));
vi.mock('./client', () => ({ prepareSolverWorker }));

const channels: MessageChannel[] = [];
class Channel extends MessageChannel {
	constructor() {
		super();
		channels.push(this);
		vi.spyOn(this.port1, 'close');
		vi.spyOn(this.port2, 'close');
	}
}
let controller: AbortController;
beforeEach(() => {
	controller = new AbortController();
	prepareSolverWorker.mockReset();
	vi.stubGlobal('MessageChannel', Channel);
});
afterEach(() => {
	controller.abort();
	for (const { port1, port2 } of channels.splice(0)) {
		port1.close();
		port2.close();
	}
	document.querySelectorAll('iframe').forEach((frame) => frame.remove());
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function message(
	to: Window,
	source: Window,
	data: unknown,
	origin = location.origin,
	ports: MessagePort[] = []
) {
	to.dispatchEvent(
		new MessageEvent('message', { source, data, origin, ports })
	);
}

function probe() {
	const connection = connectSolverFrame(controller.signal);
	const frame = document.querySelector('iframe')!;
	const host = frame.contentWindow as Window & typeof globalThis;
	return { connection, frame, host };
}

// jsdom doesn't model isolation policies or transferable ports on window
// messages. Deliver those events explicitly, but use real ports for puzzle I/O.
function wireHost(capable = true) {
	const { connection, frame, host } = probe();
	Object.assign(host, {
		crossOriginIsolated: capable,
		SharedArrayBuffer,
		MessageChannel: Channel,
		Worker: class {},
	});
	installSolverHost(host);
	const fromHost = vi
		.spyOn(host.parent, 'postMessage')
		.mockImplementation((data) => {
			message(window, host, data);
		});
	const toHost = vi
		.spyOn(host, 'postMessage')
		.mockImplementation((data, _origin, ports?: Transferable[]) => {
			message(
				host,
				host.parent,
				data,
				location.origin,
				ports as MessagePort[]
			);
		});
	const load = () => frame.dispatchEvent(new Event('load'));
	return { connection, frame, host, fromHost, toHost, load };
}

function runtime() {
	let finish: () => void;
	const next = vi.fn();
	const dispose = vi.fn();
	const start = vi.fn(
		(
			_type: string,
			_text: string,
			_callback: (r: SolverResponse) => void,
			_gridType?: GridType
		) => ({
			next,
			dispose,
		})
	);
	prepareSolverWorker.mockImplementationOnce((onClose: () => void) => {
		finish = onClose;
		return { start, dispose };
	});
	return { start, next, dispose, finish: () => finish() };
}

it('probes the ordinary same-origin frame without allocating a worker or port', async () => {
	const { connection, frame, fromHost, toHost, load } = wireHost();
	expect(frame.hidden).toBe(true);
	expect(frame.getAttribute('src')).toBe('/solver-host.html');
	expect(frame.hasAttribute('credentialless')).toBe(false);
	load();
	expect(toHost).toHaveBeenCalledExactlyOnceWith(
		handshake.probe,
		location.origin
	);
	expect(fromHost).toHaveBeenCalledExactlyOnceWith(
		handshake.supported,
		location.origin
	);
	expect(await connection).not.toBeNull();
	expect(prepareSolverWorker).not.toHaveBeenCalled();
	expect(channels).toHaveLength(0);
	controller.abort();
	expect(frame.isConnected).toBe(false);
});

it('declines a non-isolated frame promptly, without touching the solver', async () => {
	const { connection, frame, load } = wireHost(false);
	load();
	expect(await connection).toBeNull();
	expect(frame.isConnected).toBe(false);
	expect(prepareSolverWorker).not.toHaveBeenCalled();
});

it('ignores a sibling or cross-origin reply and times out without listeners or a frame', async () => {
	vi.useFakeTimers();
	const remove = vi.spyOn(window, 'removeEventListener');
	const { connection, frame, host } = probe();
	vi.spyOn(host, 'postMessage').mockImplementation(() => {});
	frame.dispatchEvent(new Event('load'));
	message(window, window, handshake.supported);
	message(window, host, handshake.unsupported, 'https://example.org');
	expect(frame.isConnected).toBe(true);
	await vi.runAllTimersAsync();
	expect(await connection).toBeNull();
	expect(frame.isConnected).toBe(false);
	expect(remove).toHaveBeenCalledWith('message', expect.any(Function));
	expect(remove).toHaveBeenCalledWith('pagehide', expect.any(Function));
	expect(frame.onload).toBeNull();
});

it.each(['error', 'abort'] as const)(
	'resolves null on %s during load',
	async (reason) => {
		const { connection, frame } = probe();
		if (reason === 'abort') {
			controller.abort();
		} else {
			frame.dispatchEvent(new Event('error'));
		}
		expect(await connection).toBeNull();
		expect(frame.isConnected).toBe(false);
	}
);

it('does not mount a frame for an already cancelled probe or without MessageChannel', async () => {
	controller.abort();
	expect(await connectSolverFrame(controller.signal)).toBeNull();
	vi.stubGlobal('MessageChannel', undefined);
	expect(await connectSolverFrame(new AbortController().signal)).toBeNull();
	expect(document.querySelector('iframe')).toBeNull();
});

it('host ignores foreign origins and non-parent senders, including after a legitimate probe', async () => {
	const { connection, host, frame, fromHost, load } = wireHost();
	message(host, frame.contentWindow!, handshake.probe);
	message(host, host.parent, handshake.probe, 'https://example.org');
	expect(fromHost).not.toHaveBeenCalled();
	load();
	await connection;
	const port = new Channel().port2 as unknown as MessagePort;
	message(host, host, handshake.prepare, location.origin, [port]);
	message(host, host.parent, handshake.prepare, 'https://example.org', [
		port,
	]);
	message(
		host,
		host.parent,
		{ type: handshake.prepare, moduleUrl: 'untrusted' },
		location.origin,
		[port]
	);
	await vi.dynamicImportSettled();
	expect(prepareSolverWorker).not.toHaveBeenCalled();
});

it('uses a separate port per prepared worker and drains idle and active workers on abort', async () => {
	const active = runtime();
	const idle = runtime();
	const { frame, connection, load } = wireHost();
	load();
	const bridge = await connection;
	const prepared = bridge.prepare();
	const callback = vi.fn();
	const client = prepared.start(
		'Fillomino',
		'|2.\n<.31\n>3.',
		callback,
		'hexagonal'
	);
	await vi.waitFor(() => expect(active.start).toHaveBeenCalledOnce());
	bridge.prepare();
	await vi.waitFor(() =>
		expect(prepareSolverWorker).toHaveBeenCalledTimes(2)
	);
	expect(idle.start).not.toHaveBeenCalled();
	expect(channels).toHaveLength(2);
	const [type, text, send, gridType] = active.start.mock.calls[0];
	expect([type, text, gridType]).toEqual([
		'Fillomino',
		'|2.\n<.31\n>3.',
		'hexagonal',
	]);
	send({ type: 'solution', output: 'diagram' });
	await vi.waitFor(() =>
		expect(callback).toHaveBeenCalledWith({
			type: 'solution',
			output: 'diagram',
		})
	);
	client.next();
	await vi.waitFor(() => expect(active.next).toHaveBeenCalledOnce());
	expect(idle.next).not.toHaveBeenCalled();
	expect(() => prepared.start('Cave', 'again', callback)).toThrow();
	controller.abort();
	expect(() => client.next()).toThrow();
	expect(() => bridge.prepare()).toThrow();
	await vi.waitFor(() => {
		expect(active.dispose).toHaveBeenCalledOnce();
		expect(idle.dispose).toHaveBeenCalledOnce();
	});
	// A stale in-flight response can't reach the departed puzzle page.
	send({ type: 'solution', output: 'stale' });
	active.finish();
	idle.finish();
	await vi.waitFor(() => expect(frame.isConnected).toBe(false));
	expect(callback).toHaveBeenCalledTimes(1);
	for (const { port1, port2 } of channels) {
		expect(port1.close).toHaveBeenCalled();
		expect(port2.close).toHaveBeenCalled();
	}
});

it('reports losing an established host to the active puzzle instead of probing again', async () => {
	const active = runtime();
	const { connection, frame, load } = wireHost();
	load();
	const bridge = await connection;
	const callback = vi.fn();
	bridge.prepare().start('Cave', 'a', callback);
	await vi.waitFor(() => expect(active.start).toHaveBeenCalledOnce());
	// A second load means the original document and its ports are gone.
	load();
	expect(callback).toHaveBeenCalledExactlyOnceWith({
		type: 'error',
		message: expect.stringContaining('no longer available'),
	});
	expect(frame.isConnected).toBe(false);
	expect(() => bridge.prepare()).toThrow();
});

it('bounds teardown if a host stops acknowledging disposal', async () => {
	vi.useFakeTimers();
	const { connection, frame, host } = probe();
	vi.spyOn(host, 'postMessage').mockImplementation(() => {});
	frame.dispatchEvent(new Event('load'));
	message(window, host, handshake.supported);
	const bridge = await connection;
	const worker = bridge.prepare();
	controller.abort();
	expect(() => worker.start('Cave', '', vi.fn())).toThrow();
	await vi.runAllTimersAsync();
	expect(channels[0].port1.close).toHaveBeenCalled();
	expect(frame.isConnected).toBe(false);
});

it('does not create a worker if the host leaves while the client module is loading', async () => {
	const { connection, host, load } = wireHost();
	load();
	const bridge = await connection;
	const prepared = bridge.prepare();
	host.dispatchEvent(new PageTransitionEvent('pagehide'));
	await vi.dynamicImportSettled();
	await vi.waitFor(() => expect(channels[0].port1.close).toHaveBeenCalled());
	expect(prepareSolverWorker).not.toHaveBeenCalled();
	expect(() => prepared.start('Cave', '', vi.fn())).toThrow();
});

it('reports a worker startup failure as a solve error, leaving the connected frame reusable', async () => {
	prepareSolverWorker.mockImplementationOnce(() => {
		throw new Error('Worker blocked by policy');
	});
	const { connection, frame, load } = wireHost();
	load();
	const bridge = await connection;
	const callback = vi.fn();
	bridge.prepare().start('Cave', 'grid', callback);
	await vi.waitFor(() => expect(channels[0].port1.close).toHaveBeenCalled());
	expect(callback).toHaveBeenCalledExactlyOnceWith({
		type: 'error',
		message: 'Worker blocked by policy',
	});
	expect(frame.isConnected).toBe(true);
	controller.abort();
	expect(frame.isConnected).toBe(false);
});

it('resolves a pending probe with null if aborted while cached', async () => {
	const { connection, frame } = probe();
	window.dispatchEvent(
		new PageTransitionEvent('pagehide', { persisted: true })
	);
	expect(frame.isConnected).toBe(true);
	controller.abort();
	expect(await connection).toBeNull();
	expect(frame.isConnected).toBe(false);
});

it('releases idle and active workers on bfcache entry and solves with the same bridge after restore', async () => {
	const active = runtime();
	const idle = runtime();
	const { connection, host, frame, load } = wireHost();
	load();
	const bridge = await connection;
	bridge.prepare().start('Cave', 'a', vi.fn());
	await vi.waitFor(() => expect(active.start).toHaveBeenCalledOnce());
	bridge.prepare();
	await vi.waitFor(() =>
		expect(prepareSolverWorker).toHaveBeenCalledTimes(2)
	);
	host.dispatchEvent(
		new PageTransitionEvent('pagehide', { persisted: true })
	);
	window.dispatchEvent(
		new PageTransitionEvent('pagehide', { persisted: true })
	);
	expect(idle.dispose).toHaveBeenCalledOnce();
	expect(active.dispose).toHaveBeenCalledOnce();
	active.finish();
	idle.finish();
	await vi.waitFor(() => expect(channels[1].port1.close).toHaveBeenCalled());
	for (const { port1, port2 } of channels) {
		expect(port1.close).toHaveBeenCalled();
		expect(port2.close).toHaveBeenCalled();
	}
	expect(frame.isConnected).toBe(true);
	window.dispatchEvent(
		new PageTransitionEvent('pageshow', { persisted: true })
	);
	const restored = runtime();
	const session = bridge.prepare().start('Cave', 'draft', vi.fn());
	await vi.waitFor(() =>
		expect(restored.start).toHaveBeenCalledWith(
			'Cave',
			'draft',
			expect.any(Function),
			undefined
		)
	);
	session.dispose();
	await vi.waitFor(() => expect(restored.dispose).toHaveBeenCalledOnce());
	restored.finish();
	window.dispatchEvent(
		new PageTransitionEvent('pagehide', { persisted: false })
	);
	await vi.waitFor(() => expect(frame.isConnected).toBe(false));
	expect(() => bridge.prepare()).toThrow();
});
