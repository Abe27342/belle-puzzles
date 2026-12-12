import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useMediaQuery } from './useMediaQuery';

it('tracks the current query and unsubscribes on query changes and unmount', () => {
	function media(query: string, matches: boolean) {
		const events = new EventTarget();
		return {
			...window.matchMedia(query),
			matches,
			addEventListener: events.addEventListener.bind(events),
			removeEventListener: events.removeEventListener.bind(events),
			dispatchEvent: events.dispatchEvent.bind(events),
		};
	}
	const narrow = media('(max-width: 48rem)', true);
	const dark = media('(prefers-color-scheme: dark)', true);
	const removeNarrow = vi.spyOn(narrow, 'removeEventListener');
	const removeDark = vi.spyOn(dark, 'removeEventListener');
	const matchMedia = vi
		.spyOn(window, 'matchMedia')
		.mockImplementation((query) =>
			query === narrow.media ? narrow : dark
		);
	try {
		const { result, rerender, unmount } = renderHook(useMediaQuery, {
			initialProps: narrow.media,
		});
		expect(result.current).toBe(true);
		act(() => {
			narrow.matches = false;
			narrow.dispatchEvent(new Event('change'));
		});
		expect(result.current).toBe(false);
		rerender(dark.media);
		expect(result.current).toBe(true);
		expect(removeNarrow).toHaveBeenCalledWith(
			'change',
			expect.any(Function)
		);
		unmount();
		expect(removeDark).toHaveBeenCalledWith(
			'change',
			expect.any(Function)
		);
	} finally {
		matchMedia.mockRestore();
	}
});
