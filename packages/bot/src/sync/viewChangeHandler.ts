import type {
	PuzzlehuntChangeEvent,
	DocumentNode,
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
	const nodes = new Map<string, DocumentNode>(
		[...after.rounds, ...after.puzzles].map((node) => [node.id, node])
	);
	const channelsToSync = new Set<string>(/* document node id_s */);
	const rolesToSync = new Set<string>(/* document node id_s */);
	const refreshParent = (node: DocumentNode) => {
		if (node.parentId !== undefined) {
			channelsToSync.add(node.parentId);
		}
	};

	const refreshRoles = (node: DocumentNode) => {
		rolesToSync.add(node.id);
		for (const child of after.rounds.find((round) => round.id === node.id)
			?.children ?? []) {
			refreshRoles(child);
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
				refreshRoles(change.after);
			}
			if (
				change.before.discord?.indexChannelId !==
				change.after.discord?.indexChannelId
			) {
				// Embeds have a reference to their parent round.
				// This ensures that reference remains valid on index channel changes
				// (though I don't think user interaction flows ever currently cause an index channel
				// to be recreated)
				for (const round of after.rounds.filter(
					(round) => round.parentId === change.after.id
				)) {
					channelsToSync.add(round.id);
				}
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
