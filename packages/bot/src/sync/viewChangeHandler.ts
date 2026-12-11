import type {
	PuzzlehuntChangeEvent,
	DocumentNode,
	Puzzle,
	Round,
} from '@belle-puzzles/puzzlehunt-model';

/** Existing nodes affected by changes between two committed views. */
export interface PuzzlehuntSyncWork {
	readonly channelsToSync: readonly DocumentNode[];
	readonly rolesToSync: readonly DocumentNode[];
}

/** Calculate affected work without external operations or model mutations. */
export function calculateChangeWork({
	after,
	changes,
}: PuzzlehuntChangeEvent): PuzzlehuntSyncWork {
	const nodes = new Map<string, Puzzle | Round>(
		[...after.rounds, ...after.puzzles].map((node) => [node.id, node])
	);
	const channelsToSync = new Set<string>(/* document node id_s */);
	const rolesToSync = new Set<string>(/* document node id_s */);
	const refreshParent = (node: DocumentNode) => {
		if (node.parentId !== undefined) {
			channelsToSync.add(node.parentId);
		}
	};

	const subtree = (id: string, target: Set<string>) => {
		if (target.has(id)) return;
		target.add(id);
		const node = nodes.get(id);
		if (node?.type === 'round') {
			for (const child of node.children) {
				subtree(child.id, target);
			}
		}
	};
	const breadcrumbChanges = new Set<string>();

	for (const change of changes) {
		if (change.type === 'node-removed') {
			refreshParent(change.node);
		} else if (change.type === 'node-added') {
			channelsToSync.add(change.node.id);
			refreshParent(change.node);
		} else {
			channelsToSync.add(change.after.id);
			refreshParent(change.before);
			refreshParent(change.after);
			if (
				change.before.parentId !== change.after.parentId ||
				change.before.discord?.roleId !== change.after.discord?.roleId
			) {
				subtree(change.after.id, rolesToSync);
			}
			if (
				change.after.type === 'round' &&
				(change.before.name !== change.after.name ||
					change.before.parentId !== change.after.parentId ||
					change.before.discord?.indexChannelId !==
						change.after.discord?.indexChannelId)
			) {
				subtree(change.after.id, breadcrumbChanges);
			}
		}
	}

	const resolveNodes = (ids: Set<string>): DocumentNode[] =>
		Array.from(ids).flatMap((id) => {
			const node = nodes.get(id);
			return node === undefined ? [] : [node];
		});
	return {
		channelsToSync: resolveNodes(
			new Set([...channelsToSync, ...breadcrumbChanges])
		),
		rolesToSync: resolveNodes(rolesToSync),
	};
}
