import * as React from 'react';
import type { PuzzlehuntView } from '@belle-puzzles/puzzlehunt-model';
import {
	projectHuntTree,
	type HuntTreeEntry,
	type HuntTreeView,
} from './huntTreeProjection';

function initiallyExpanded(hunt: PuzzlehuntView, nodeId?: string) {
	const ids = new Set<string>();
	if (nodeId) {
		const parents = new Map(
			hunt.rounds.map((round) => [round.id, round.parentId])
		);
		let parent = parents.has(nodeId)
			? nodeId
			: hunt.puzzles.find((puzzle) => puzzle.id === nodeId)?.parentId;
		while (parent) {
			ids.add(parent);
			parent = parents.get(parent);
		}
	}
	return ids;
}

/** Search follows the rendered order and expansion, never the model's flat puzzle index. */
export function useHuntTreeSearch(
	hunt: PuzzlehuntView,
	view: HuntTreeView,
	initialNodeId?: string,
	showSolved = true
) {
	const [query, setQuery] = React.useState('');
	const [expanded, setExpanded] = React.useState(() =>
		initiallyExpanded(hunt, initialNodeId)
	);
	const [collapsedMatches, setCollapsedMatches] = React.useState(
		new Set<string>()
	);
	const [cursor, setCursor] = React.useState<string>();
	const [focused, setFocused] = React.useState(false);
	const activeLink = React.useRef<HTMLAnchorElement>(null);
	const treeId = React.useId();
	const filtering = !!query.trim();

	const results = React.useMemo(
		() => projectHuntTree(hunt, query, view, showSolved),
		[hunt, query, view, showSolved]
	);
	const isExpanded = React.useCallback(
		(id: string) =>
			filtering ? !collapsedMatches.has(id) : expanded.has(id),
		[filtering, collapsedMatches, expanded]
	);
	const onExpand = React.useCallback(
		(id: string, open: boolean) => {
			const update = filtering ? setCollapsedMatches : setExpanded;
			const include = filtering ? !open : open;
			update((previous) => {
				if (previous.has(id) === include) {
					return previous;
				}
				const next = new Set(previous);
				if (include) {
					next.add(id);
				} else {
					next.delete(id);
				}
				return next;
			});
		},
		[filtering]
	);
	const puzzles = React.useMemo(() => {
		const ids: string[] = [];
		function visit(entry: HuntTreeEntry) {
			if (entry.node.type === 'puzzle') {
				ids.push(entry.node.id);
			} else if (isExpanded(entry.node.id)) {
				entry.children?.forEach(visit);
			}
		}
		results.entries.forEach(visit);
		return ids;
	}, [results, isExpanded]);
	const cursorIndex = cursor === undefined ? -1 : puzzles.indexOf(cursor);
	const index = cursorIndex >= 0 ? cursorIndex : filtering ? 0 : -1;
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
		...results,
		isExpanded,
		onExpand,
		activeId,
		activeLink,
		treeId,
		filter: {
			value: query,
			onChange(value: string) {
				// Carry the visible selection, including a fallback, into the next query.
				setCursor(activeId);
				setQuery(value);
				setCollapsedMatches(new Set());
			},
			inputProps: {
				onKeyDown,
				onFocus: () => setFocused(true),
				onBlur: () => setFocused(false),
				'aria-controls': results.entries.length ? treeId : undefined,
				'aria-activedescendant': activeId
					? `puzzle-obj-${activeId}`
					: undefined,
			},
		},
	};
}
