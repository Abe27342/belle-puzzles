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

	const subtree = function* (id: string): Iterable<string> {
		yield id;
		const node = nodes.get(id);
		if (node?.type === 'round') {
			for (const child of node.children) {
				yield* subtree(child.id);
			}
		}
	};

	const addSubtreeIds = (id: string, target: Set<string>) => {
		for (const subId of subtree(id)) {
			target.add(subId);
		}
	};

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
				addSubtreeIds(change.after.id, rolesToSync);
			}
			if (
				change.after.type === 'round' &&
				(change.before.name !== change.after.name ||
					change.before.parentId !== change.after.parentId ||
					change.before.discord?.indexChannelId !==
						change.after.discord?.indexChannelId)
			) {
				// Puzzle embeds display the spine of their round heritage.
				// Renaming or moving this round changes that path for puzzles at any depth below it.
				addSubtreeIds(change.after.id, channelsToSync);
			}
		}
	}

	const resolveNodes = (ids: Set<string>): DocumentNode[] =>
		Array.from(ids).flatMap((id) => {
			const node = nodes.get(id);
			return node === undefined ? [] : [node];
		});
	return {
		channelsToSync: resolveNodes(channelsToSync),
		rolesToSync: resolveNodes(rolesToSync),
	};
}
