import { useLayoutEffect, useState, type RefObject } from 'react';
import { useMatch } from 'react-router-dom';
import type { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import { useSolveNotificationPreference } from '../../store/solveNotifications';
import {
	readLocalStorageItem,
	writeLocalStorageItem,
} from '../../useLocalStorage';

interface SolveNotice {
	puzzleId: string;
	name: string;
	answer: string;
	storageKey: string;
	// A dismissal newer than the last observed unsolved revision covers this solve.
	before: number;
}

function dismissalRevision(raw: string | null) {
	const revision = Number(raw);
	if (Number.isSafeInteger(revision) && revision >= 0) {
		return revision;
	}
	console.warn('Ignoring an invalid solve dismissal revision.');
	return 0;
}

export function useSolveNotifications(
	model: PuzzlehuntModel | undefined,
	userId: string | undefined,
	firstCaughtUpRevision: RefObject<number>
) {
	const preference = useSolveNotificationPreference();
	const workspace = useMatch('/hunt/:guildId/puzzle/:puzzleId');
	const all = preference === 'all';
	const activePuzzleId =
		preference === 'active' ? workspace?.params.puzzleId : undefined;
	const [notices, setNotices] = useState<SolveNotice[]>([]);

	useLayoutEffect(() => {
		if (!model || !userId) {
			return;
		}
		const { guildId, huntId, revision } = model.committedSnapshot;
		let previousRevision = revision;
		const prefix = `belle.solveDismissed:${userId}:${guildId}:${huntId}:`;
		setNotices((current) =>
			current.filter(
				(notice) => all || notice.puzzleId === activePuzzleId
			)
		);

		const unsubscribe = model.subscribeChanges(({ changes }) => {
			const caughtUpRevision = firstCaughtUpRevision.current;
			const before = Math.max(previousRevision, caughtUpRevision ?? 0);
			previousRevision = model.committedSnapshot.revision;
			if (caughtUpRevision === null || (!all && !activePuzzleId)) {
				return;
			}
			const added: SolveNotice[] = [];
			const removed = new Set<string>();
			for (const change of changes) {
				const node =
					change.type === 'node-changed' ? change.after : change.node;
				if (
					node.type !== 'puzzle' ||
					(!all && node.id !== activePuzzleId)
				) {
					continue;
				}
				if (change.type === 'node-removed' || !node.answer) {
					removed.add(node.id);
					continue;
				}
				if (
					change.type === 'node-changed' &&
					change.before.type === 'puzzle' &&
					change.before.answer
				) {
					continue;
				}
				const storageKey = prefix + node.id;
				if (
					dismissalRevision(readLocalStorageItem(storageKey)) > before
				) {
					continue;
				}
				added.push({
					puzzleId: node.id,
					name: node.name,
					answer: node.answer,
					storageKey,
					before,
				});
			}
			if (added.length || removed.size) {
				setNotices((current) =>
					current
						.filter((n) => !removed.has(n.puzzleId))
						.concat(added)
				);
			}
		});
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
	}, [model, userId, all, activePuzzleId, firstCaughtUpRevision]);

	function dismiss(notice: SolveNotice) {
		setNotices((current) => current.filter((n) => n !== notice));
		// If closed before confirmation, the card is only dismissed in this tab.
		const snapshot = model?.committedSnapshot;
		const node = snapshot?.document.nodes[notice.puzzleId];
		if (
			snapshot &&
			node?.type === 'puzzle' &&
			node.answer &&
			dismissalRevision(readLocalStorageItem(notice.storageKey)) <
				snapshot.revision
		) {
			writeLocalStorageItem(notice.storageKey, String(snapshot.revision));
		}
	}
	return { notices, dismiss };
}
