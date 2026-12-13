import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';
import { useMatch } from 'react-router-dom';
import type {
	PuzzlehuntModel,
	PuzzlehuntNodeChange,
} from '@belle-puzzles/puzzlehunt-model/model';
import { useSolveNotificationPreference } from '../../store/solveNotifications';
import {
	readLocalStorageItem,
	writeLocalStorageItem,
} from '../../useLocalStorage';

interface SolveNotice {
	puzzleId: string;
	name: string;
	answer: string;
	/**
	 * The local storage key used to track dismissals of this solve notification.
	 *
	 * The value at this key is treated as a revision, and is intended to signify that
	 * notifications for this puzzle and answer have been dismissed through that revision.
	 *
	 * (Note that puzzles can be solved multiple times, in practice in cases where someone made an error,
	 * or for more exotic things like puzzles with multiple answers that were input separately as "answer1" and later "answer1, answer2").
	 */
	storageKey: string;
	// Revision before this tab observed the answer change.
	before: number;
}

function puzzleAnswerChange(change: PuzzlehuntNodeChange) {
	const puzzle = change.type === 'node-changed' ? change.after : change.node;
	if (puzzle.type !== 'puzzle') {
		return;
	}
	if (change.type === 'node-removed') {
		return { puzzle, answer: undefined };
	}
	const previousAnswer =
		change.type === 'node-changed' && change.before.type === 'puzzle'
			? change.before.answer
			: undefined;
	if (puzzle.answer !== previousAnswer) {
		return { puzzle, answer: puzzle.answer };
	}
}

function dismissalRevision(raw: string | null) {
	const revision = Number(raw);
	if (Number.isSafeInteger(revision) && revision >= 0) {
		return revision;
	}
	console.warn('Ignoring an invalid solve dismissal revision.');
	return 0;
}

function usePuzzleNotificationFilter() {
	const preference = useSolveNotificationPreference();
	const workspace = useMatch('/hunt/:guildId/puzzle/:puzzleId');
	const all = preference === 'all';
	const activePuzzleId =
		preference === 'active' ? workspace?.params.puzzleId : undefined;
	return useCallback(
		(puzzleId: string) => all || puzzleId === activePuzzleId,
		[all, activePuzzleId]
	);
}

export function useSolveNotifications(
	model: PuzzlehuntModel | undefined,
	userId: string | undefined,
	firstCaughtUpRevision: RefObject<number>
) {
	const shouldShowNotificationForPuzzle = usePuzzleNotificationFilter();
	const [notices, setNotices] = useState<SolveNotice[]>([]);

	useLayoutEffect(() => {
		if (!model || !userId) {
			return;
		}
		const { guildId, huntId, revision } = model.committedSnapshot;
		let previousRevision = revision;
		const prefix = `belle.solveDismissed:${userId}:${guildId}:${huntId}:`;
		setNotices((current) =>
			current.filter((notice) =>
				shouldShowNotificationForPuzzle(notice.puzzleId)
			)
		);

		const unsubscribe = model.subscribeChanges(({ changes }) => {
			const caughtUpRevision = firstCaughtUpRevision.current;
			const before = Math.max(previousRevision, caughtUpRevision ?? 0);
			previousRevision = model.committedSnapshot.revision;
			if (caughtUpRevision === null) {
				return;
			}
			const added: SolveNotice[] = [];
			const changedIds = new Set<string>();
			for (const change of changes) {
				const update = puzzleAnswerChange(change);
				if (
					!update ||
					!shouldShowNotificationForPuzzle(update.puzzle.id)
				) {
					continue;
				}
				const { puzzle, answer } = update;
				changedIds.add(puzzle.id);
				const storageKey = `${prefix}${puzzle.id}:${answer}`;
				if (
					answer !== undefined &&
					dismissalRevision(readLocalStorageItem(storageKey)) <=
						before
				) {
					added.push({
						puzzleId: puzzle.id,
						name: puzzle.name,
						answer,
						storageKey,
						before,
					});
				}
			}
			if (changedIds.size) {
				setNotices((current) =>
					current
						.filter((n) => !changedIds.has(n.puzzleId))
						.concat(added)
				);
			}
		});

		// Respond to dismissals of notifications initiated in other tabs.
		const onStorage = ({ key, newValue }: StorageEvent) => {
			if (key?.startsWith(prefix) && newValue !== null) {
				const revision = dismissalRevision(newValue);
				setNotices((current) =>
					current.filter(
						(n) => n.storageKey !== key || n.before >= revision
					)
				);
			}
		};
		window.addEventListener('storage', onStorage);
		return () => {
			unsubscribe();
			window.removeEventListener('storage', onStorage);
		};
	}, [model, userId, shouldShowNotificationForPuzzle, firstCaughtUpRevision]);

	function dismiss(notice: SolveNotice) {
		setNotices((current) => current.filter((n) => n !== notice));
		// If closed before confirmation, the card is only dismissed in this tab.
		const snapshot = model?.committedSnapshot;
		const node = snapshot?.document.nodes[notice.puzzleId];
		if (
			snapshot &&
			node?.type === 'puzzle' &&
			node.answer === notice.answer &&
			dismissalRevision(readLocalStorageItem(notice.storageKey)) <
				snapshot.revision
		) {
			writeLocalStorageItem(notice.storageKey, String(snapshot.revision));
		}
	}
	return { notices, dismiss };
}
