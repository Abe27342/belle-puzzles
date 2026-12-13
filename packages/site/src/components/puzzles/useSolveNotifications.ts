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
	storageKey: string;
	// Tabs can first see the same solve at different revisions. The solve is
	// somewhere in (before, through], not necessarily at `through` itself.
	before: number;
	through: number;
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
	firstLiveRevision: RefObject<number>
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
		let previous = model.committedSnapshot;
		const { guildId, huntId } = previous;
		const prefix = `belle.solveDismissed:${userId}:${guildId}:${huntId}:`;
		setNotices((current) =>
			current.filter(
				(notice) => all || notice.puzzleId === activePuzzleId
			)
		);

		const unsubscribe = model.subscribe(() => {
			const before = previous;
			const after = model.committedSnapshot;
			if (before.revision === after.revision) {
				return;
			}
			previous = after;
			// Advance silently through initial catch-up. Later reconnects keep the same boundary.
			if (
				firstLiveRevision.current === null ||
				before.revision < firstLiveRevision.current
			) {
				return;
			}
			if (!all && !activePuzzleId) {
				return;
			}
			const nodes = after.document.nodes;
			const candidates = all
				? Object.values(nodes)
				: [nodes[activePuzzleId]];
			const added: SolveNotice[] = [];
			for (const node of candidates) {
				if (node?.type !== 'puzzle' || !node.answer) {
					continue;
				}
				const old = before.document.nodes[node.id];
				if (old?.type === 'puzzle' && old.answer) {
					continue;
				}
				const storageKey = prefix + node.id;
				if (
					dismissalRevision(readLocalStorageItem(storageKey)) >
					before.revision
				) {
					continue;
				}
				added.push({
					puzzleId: node.id,
					storageKey,
					before: before.revision,
					through: after.revision,
				});
			}
			setNotices((current) => {
				const remaining = current.filter(({ puzzleId }) => {
					const node = nodes[puzzleId];
					return node?.type === 'puzzle' && node.answer;
				});
				return !added.length && remaining.length === current.length
					? current
					: remaining.concat(added);
			});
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
	}, [model, userId, all, activePuzzleId, firstLiveRevision]);

	function dismiss(notice: SolveNotice) {
		setNotices((current) => current.filter((n) => n !== notice));
		if (
			dismissalRevision(readLocalStorageItem(notice.storageKey)) <
			notice.through
		) {
			writeLocalStorageItem(notice.storageKey, String(notice.through));
		}
	}
	return { notices, dismiss };
}
