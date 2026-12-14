import { focusTab, type CompanionTab } from './hunts.js';
import type { AssociatedUrl } from './puzzleAssociations.js';

/** Offer the toggle only when the browser can both create and separate a native split. */
export function supportsSplitView() {
	return (
		typeof chrome.tabs.createSplit === 'function' &&
		typeof chrome.tabs.unsplit === 'function'
	);
}

/** Return undefined when a tab is not split; Chrome uses a negative sentinel and zero is a valid ID. */
export function getSplitViewId(tab: CompanionTab) {
	return tab.splitViewId !== undefined && tab.splitViewId >= 0
		? tab.splitViewId
		: undefined;
}

/** Pair only distinct, unsplit tabs from the same window and group with the same pin state. */
export function canPairTabsInSplit(source: CompanionTab, peer: CompanionTab) {
	return (
		source.id !== peer.id &&
		source.windowId === peer.windowId &&
		source.groupId === peer.groupId &&
		source.pinned === peer.pinned &&
		getSplitViewId(source) === undefined &&
		getSplitViewId(peer) === undefined
	);
}

/**
 * Split the source with its counterpart, reusing an existing tab without reloading it.
 * Open the URL only if no peer was found; do not break another split or change a tab's group.
 */
export async function createPuzzleSplit(
	source: CompanionTab,
	peer: CompanionTab | undefined,
	peerUrl: AssociatedUrl,
	sourceOnLeft: boolean
) {
	if (getSplitViewId(source) !== undefined) {
		// A delayed request to create a split must not undo one made in the meantime.
		throw new Error(
			'This tab is now in a split. Invoke Toggle split view again.'
		);
	}
	if (!peer) {
		await chrome.tabs.create({
			url: peerUrl,
			windowId: source.windowId,
			splitWithTabId: source.id,
			index: source.index + Number(sourceOnLeft),
			active: false,
		});
	} else {
		if (!canPairTabsInSplit(source, peer)) {
			throw new Error(
				'To split existing tabs, use the same group and pin state, outside other splits.'
			);
		}
		const adjacent = peer.index === source.index + (sourceOnLeft ? 1 : -1);
		if (!adjacent) {
			// Removing a tab to the left shifts the source index down by one.
			const index =
				source.index +
				Number(sourceOnLeft) -
				Number(peer.index < source.index);
			await chrome.tabs.move(peer.id, { index });
		}
		await chrome.tabs.createSplit(
			sourceOnLeft ? [source.id, peer.id] : [peer.id, source.id]
		);
	}
	await focusTab(source);
}
