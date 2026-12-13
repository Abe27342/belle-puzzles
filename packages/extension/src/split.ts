import { focusTab, type CompanionTab } from './hunts.js';

export function supportsSplitView() {
	return (
		typeof chrome.tabs.createSplit === 'function' &&
		typeof chrome.tabs.unsplit === 'function'
	);
}

function getSplitViewId(tab: CompanionTab) {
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
		getSplitViewId(source) === getSplitViewId(peer)
	);
}

export async function createPuzzleSplit(
	source: CompanionTab,
	peer: CompanionTab | undefined,
	peerUrl: string,
	sourceOnLeft: boolean
) {
	const existing = getSplitViewId(source);
	if (!peer) {
		if (existing !== undefined) {
			throw new Error(
				'This tab is already split, but Belle cannot verify the other pane as its counterpart. Enable tab discovery or leave the existing split.'
			);
		}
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
		if (existing === undefined || !adjacent) {
			if (existing !== undefined) {
				// Only undo our requested pair to reverse it, never another split.
				await chrome.tabs.unsplit(existing);
			}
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
	}
	await focusTab(source);
}
