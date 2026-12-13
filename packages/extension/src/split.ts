import { focusTab, type CompanionTab } from './hunts.js';

export function supportsSplitView() {
	return (
		typeof chrome.tabs.createSplit === 'function' &&
		typeof chrome.tabs.unsplit === 'function'
	);
}

export function getSplitViewId(tab: CompanionTab) {
	return tab.splitViewId !== undefined && tab.splitViewId >= 0
		? tab.splitViewId
		: undefined;
}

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

export async function createPuzzleSplit(
	source: CompanionTab,
	peer: CompanionTab | undefined,
	peerUrl: string,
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
