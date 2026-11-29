import { expect, it, vi } from 'vitest';
import { renderPenpaScene } from './penpaRenderer';

const blank = { faceWidth: 1, faceHeight: 1, marks: [] };

it('keeps concurrent Penpa exports isolated and disposes both success and failure frames', async () => {
	const success = renderPenpaScene(blank);
	const failure = renderPenpaScene(blank);
	const frames = document.querySelectorAll('iframe');
	expect(frames).toHaveLength(2);
	const renderScene = vi.fn(async () => ({
		png: new Blob(['png']),
		width: 72,
		height: 72,
	}));
	Object.assign(frames[0].contentWindow!, { renderScene });
	frames[1].dispatchEvent(new Event('load'));
	await expect(failure).rejects.toThrow('unavailable');
	expect(frames[0].isConnected).toBe(true);
	expect(frames[1].isConnected).toBe(false);
	frames[0].dispatchEvent(new Event('load'));
	await expect(success).resolves.toMatchObject({
		png: { type: 'image/png', size: 3 },
		width: 72,
		height: 72,
	});
	expect(renderScene).toHaveBeenCalledWith(blank, window.devicePixelRatio);
	expect(frames[0].isConnected).toBe(false);
});

it('disposes an unresponsive host and permits retry', async () => {
	vi.useFakeTimers();
	try {
		const failure = expect(renderPenpaScene(blank)).rejects.toThrow(
			'timed out'
		);
		await vi.runAllTimersAsync();
		await failure;
		expect(document.querySelector('iframe')).toBeNull();
	} finally {
		vi.useRealTimers();
	}
});
