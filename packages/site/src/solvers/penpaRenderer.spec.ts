import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { preparePenpaRenderer, renderPenpaScene } from './penpaRenderer';

const blank = {
	type: 'square' as const,
	cells: [{ x: 0, y: 0 }],
	marks: [],
};
const image = { png: new Blob(['png']), width: 72, height: 72 };
let leave: () => void;
let idle: IdleRequestCallback;
beforeEach(() => {
	vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) => {
		idle = callback;
		return 1;
	});
	vi.stubGlobal('cancelIdleCallback', vi.fn());
	leave = preparePenpaRenderer();
});
afterEach(() => {
	leave();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function frame() {
	const element = document.querySelector('iframe');
	if (!element) {
		throw new Error('Expected a Penpa host');
	}
	return element;
}

it('warms a single frame at idle and serializes exports through PNG completion', async () => {
	expect(document.querySelector('iframe')).toBeNull();
	idle({ didTimeout: false, timeRemaining: () => 10 });
	const warmed = frame();
	let finish!: (value: typeof image) => void;
	const draw = vi
		.fn(async () => image)
		.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				})
		);
	Object.assign(warmed.contentWindow!, { renderScene: draw });
	warmed.dispatchEvent(new Event('load'));
	const first = renderPenpaScene(blank);
	const other = { ...blank, cells: [...blank.cells, { x: 1, y: 0 }] };
	const second = renderPenpaScene(other);
	await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(1));
	expect(draw).toHaveBeenNthCalledWith(1, blank, window.devicePixelRatio);
	finish(image);
	await expect(first).resolves.toMatchObject({
		width: 72,
		height: 72,
		png: { type: 'image/png' },
	});
	await second;
	expect(draw).toHaveBeenNthCalledWith(2, other, window.devicePixelRatio);
	expect(document.querySelectorAll('iframe')).toHaveLength(1);
	expect(frame()).toBe(warmed);
});

it('accepts a request before idle and does not poison the queue after an invalid scene', async () => {
	const first = renderPenpaScene(blank);
	const second = renderPenpaScene(blank);
	const draw = vi
		.fn(async () => image)
		.mockRejectedValueOnce(new Error('Invalid mark'));
	Object.assign(frame().contentWindow!, { renderScene: draw });
	idle({ didTimeout: true, timeRemaining: () => 0 });
	frame().dispatchEvent(new Event('load'));
	await expect(first).rejects.toThrow('Invalid mark');
	await second;
	expect(draw).toHaveBeenCalledTimes(2);
	expect(document.querySelectorAll('iframe')).toHaveLength(1);
});

it('releases pending and queued requests when leaving the route', async () => {
	const results = Promise.allSettled([
		renderPenpaScene(blank),
		renderPenpaScene(blank),
	]);
	leave();
	expect(await results).toMatchObject([
		{ status: 'rejected', reason: { name: 'AbortError' } },
		{ status: 'rejected', reason: { name: 'AbortError' } },
	]);
	expect(window.cancelIdleCallback).toHaveBeenCalledWith(1);
	expect(document.querySelector('iframe')).toBeNull();
});

it('discards a stalled render and loads a fresh frame on retry', async () => {
	vi.useFakeTimers();
	const failure = expect(renderPenpaScene(blank)).rejects.toThrow(
		'timed out'
	);
	const stalled = frame();
	Object.assign(stalled.contentWindow!, {
		renderScene: () => new Promise(() => {}),
	});
	stalled.dispatchEvent(new Event('load'));
	await vi.runAllTimersAsync();
	await failure;
	expect(stalled.isConnected).toBe(false);
	const retry = renderPenpaScene(blank);
	Object.assign(frame().contentWindow!, { renderScene: async () => image });
	frame().dispatchEvent(new Event('load'));
	await expect(retry).resolves.toMatchObject({ width: 72 });
});
