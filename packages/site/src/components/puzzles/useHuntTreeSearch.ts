import * as React from 'react';
import type { PuzzlehuntView } from '@belle-puzzles/puzzlehunt-model';
import { usePuzzleSearchNavigation } from '../usePuzzleSearchNavigation';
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
	return {
		...results,
		isExpanded,
		onExpand,
		treeId,
		...usePuzzleSearchNavigation({
			query,
			puzzles,
			controls: results.entries.length ? treeId : undefined,
			linkId: (id) => `puzzle-obj-${id}`,
			onChange(value: string) {
				setQuery(value);
				setCollapsedMatches(new Set());
			},
		}),
	};
}
