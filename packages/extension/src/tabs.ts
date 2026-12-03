import { route, type WorkspaceRoute } from './routes.js';

// Chrome also uses Tab for sessions and closed tabs, where id is optional.
export type LiveTab = chrome.tabs.Tab & { id: number };
export function isLiveTab(tab?: chrome.tabs.Tab): tab is LiveTab {
	return tab !== undefined && typeof tab.id === 'number';
}
export function liveTab(tab: chrome.tabs.Tab): LiveTab {
	if (!isLiveTab(tab)) throw new Error('No live tab ID.');
	return tab;
}

export async function tabById(id?: number | null) {
	if (id == null) return;
	try {
		return liveTab(await chrome.tabs.get(id));
	} catch (error) {
		if (
			!(error instanceof Error) ||
			!/No tab with id|Invalid tab ID/i.test(error.message)
		)
			throw error;
	}
}
export async function member(id: number | null | undefined, windowId: number) {
	const tab = await tabById(id);
	return tab?.windowId === windowId ? tab : undefined;
}
export async function currentRoute(id: number, documentId?: string) {
	const raw: unknown = await chrome.tabs.sendMessage(
		id,
		{ type: 'belleRoute' },
		{ frameId: 0, ...(documentId && { documentId }) }
	);
	if (typeof raw !== 'string') throw new Error('No Belle route in this tab.');
	return route(raw);
}
export async function matches(
	tab: LiveTab | undefined,
	page: WorkspaceRoute,
	documentId?: string
) {
	if (!tab) return false;
	try {
		if (tab.pendingUrl) {
			const pending = route(tab.pendingUrl);
			if (pending.kind !== 'workspace' || pending.key !== page.key)
				return false;
		}
		const current = await currentRoute(tab.id, documentId);
		return current.kind === 'workspace' && current.key === page.key;
	} catch {
		// Closed, navigating, or no longer a Belle document: never reuse or close it.
		return false;
	}
}
export async function adjacent(tab: LiveTab, url: string, active: boolean) {
	return liveTab(
		await chrome.tabs.create({
			url,
			active,
			index: tab.index + 1,
			windowId: tab.windowId,
		})
	);
}
export async function focus(tab: LiveTab) {
	await chrome.tabs.update(tab.id, { active: true });
	await chrome.windows.update(tab.windowId, { focused: true });
}
export function canSplit() {
	return (
		typeof chrome.tabs.createSplit === 'function' &&
		typeof chrome.tabs.unsplit === 'function'
	);
}
// Older browsers omit splitViewId; newer ones use a negative sentinel for unsplit tabs.
function inSplit(id?: number): id is number {
	return id !== undefined && id >= 0;
}
export function shareSplit(a: LiveTab, b: LiveTab) {
	return inSplit(a.splitViewId) && a.splitViewId === b.splitViewId;
}
export async function arrange(
	workspace: LiveTab,
	puzzle: LiveTab,
	split: boolean
) {
	const { tabs } = chrome;
	if (!canSplit()) {
		if (split) throw new Error('This browser does not support split view.');
		return;
	}
	if (
		inSplit(workspace.splitViewId) &&
		workspace.splitViewId === puzzle.splitViewId
	) {
		if (!split) await tabs.unsplit(workspace.splitViewId);
		return;
	}
	if (!split) return;
	if (
		inSplit(workspace.splitViewId) ||
		inSplit(puzzle.splitViewId) ||
		workspace.windowId !== puzzle.windowId ||
		workspace.pinned !== puzzle.pinned ||
		workspace.groupId !== puzzle.groupId
	) {
		throw new Error(
			'Place both tabs in the same window and group, with matching pin state and outside other splits.'
		);
	}
	if (Math.abs(workspace.index - puzzle.index) !== 1) {
		await tabs.move(puzzle.id, {
			index: workspace.index + (puzzle.index > workspace.index ? 1 : 0),
		});
	}
	await tabs.createSplit([workspace.id, puzzle.id]);
}
