import { useEffect } from 'react';

export function puzzleSearchShortcutLabel() {
	return /Mac|iPhone|iPad|iPod/i.test(navigator.platform)
		? '\u2318 K'
		: 'Ctrl K';
}

/** Listen in the host document; key events inside a cross-origin sheet stay there. */
export function usePuzzleSearchShortcut(
	enabled: boolean,
	handle: (event: KeyboardEvent) => void
) {
	useEffect(() => {
		if (!enabled) {
			return;
		}
		const onKeyDown = (event: KeyboardEvent) => {
			if (
				!event.defaultPrevented &&
				!event.isComposing &&
				event.keyCode !== 229 &&
				!event.altKey &&
				!event.shiftKey &&
				event.ctrlKey !== event.metaKey &&
				event.key.toLowerCase() === 'k'
			) {
				handle(event);
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	}, [enabled, handle]);
}
