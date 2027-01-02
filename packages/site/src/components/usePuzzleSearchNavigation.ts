import * as React from 'react';

/** Keep focus in the search field while navigating the visible links in display order. */
export function usePuzzleSearchNavigation({
	query,
	puzzles,
	controls,
	linkId,
	onChange,
}: {
	query: string;
	puzzles: readonly string[];
	controls?: string;
	linkId(id: string): string;
	onChange(value: string): void;
}) {
	const [cursor, setCursor] = React.useState<string>();
	const [focused, setFocused] = React.useState(false);
	const activeLink = React.useRef<HTMLAnchorElement>(null);
	const cursorIndex = cursor === undefined ? -1 : puzzles.indexOf(cursor);
	const index = cursorIndex >= 0 ? cursorIndex : query.trim() ? 0 : -1;
	const activeId = focused ? puzzles[index] : undefined;
	React.useLayoutEffect(() => {
		if (activeId && cursor === activeId) {
			activeLink.current?.scrollIntoView?.({ block: 'nearest' });
		}
	}, [activeId, cursor]);

	function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
		if (
			event.defaultPrevented ||
			event.nativeEvent.isComposing ||
			event.nativeEvent.keyCode === 229 ||
			event.altKey ||
			event.ctrlKey ||
			event.metaKey ||
			event.shiftKey ||
			!puzzles.length
		) {
			return;
		}
		if (event.key === 'Tab' && activeLink.current) {
			const link = activeLink.current;
			link.focus();
			if (link.ownerDocument.activeElement === link) {
				event.preventDefault();
			}
		} else if (event.key === 'Enter' && activeLink.current) {
			event.preventDefault();
			if (!event.repeat) {
				activeLink.current.click();
			}
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const next = index + (event.key === 'ArrowDown' ? 1 : -1);
			setCursor(puzzles[Math.max(0, Math.min(next, puzzles.length - 1))]);
		}
	}
	return {
		activeId,
		activeLink,
		filter: {
			value: query,
			onChange(value: string) {
				// Carry the visible selection, including a fallback, into the next query.
				setCursor(activeId);
				onChange(value);
			},
			inputProps: {
				onKeyDown,
				onFocus: () => setFocused(true),
				onBlur: () => setFocused(false),
				'aria-controls': controls,
				'aria-activedescendant': activeId
					? linkId(activeId)
					: undefined,
			},
		},
	};
}
