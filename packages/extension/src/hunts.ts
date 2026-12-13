import { huntKey, huntPath, type Hunt } from './destinations.js';
import { isCompanionDirectory, type CompanionDirectory } from './protocol.js';

export type LiveTab = chrome.tabs.Tab & { id: number };
export interface OpenHunt {
	tab: LiveTab;
	hunt: Hunt;
	directory: CompanionDirectory;
}
export interface Preferences {
	hunt?: Hunt;
	preferred: 'workspace' | 'sheet';
	otherWindows: boolean;
}
export async function preferences(): Promise<Preferences> {
	return {
		preferred: 'workspace',
		otherWindows: false,
		...(await chrome.storage.local.get<Partial<Preferences>>([
			'preferred',
			'otherWindows',
			'hunt',
		])),
	};
}
export function live(tab: chrome.tabs.Tab): tab is LiveTab {
	return tab.id !== undefined && !tab.incognito;
}
const origins = new Set(
	chrome.runtime
		.getManifest()
		.content_scripts?.[0].include_globs?.map(
			(pattern) => new URL(pattern).origin
		)
);
export function belleRoute(address?: string) {
	if (!address || !URL.canParse(address)) {
		return undefined;
	}
	const url = new URL(address);
	return origins.has(url.origin) &&
		/^\/hunt\/[^/]+(?:\/puzzle\/[^/]+)?\/?$/.test(url.pathname)
		? url
		: undefined;
}
export function within(address: string | undefined, hunt: Hunt) {
	const url = belleRoute(address);
	return (
		!!url &&
		(url.origin + url.pathname).replace(/\/$/, '').split('/puzzle/')[0] ===
			huntPath(hunt)
	);
}
function isUnavailable(error: unknown) {
	return (
		error instanceof Error &&
		/Receiving end does not exist|No tab with id|message port closed|tab was closed/i.test(
			error.message
		)
	);
}
export async function openHunt(tab: LiveTab): Promise<OpenHunt | undefined> {
	const route = belleRoute(tab.url);
	if (!route || (tab.pendingUrl && tab.pendingUrl !== tab.url)) {
		return;
	}
	let reply;
	try {
		reply = await chrome.tabs.sendMessage(
			tab.id,
			{ type: 'directory' },
			{ frameId: 0 }
		);
	} catch (error) {
		if (!isUnavailable(error)) {
			throw error;
		}
		return;
	}
	if (!reply?.ok) {
		return;
	}
	if (!isCompanionDirectory(reply.directory)) {
		throw new Error(
			'Unrecognized Belle directory. Update Belle and its extension.'
		);
	}
	const directory = reply.directory;
	const { guildId, huntId, owner, name } = directory;
	const hunt = { origin: route.origin, guildId, huntId, owner, name };
	if (within(tab.url, hunt)) {
		return { tab, directory, hunt };
	}
}
export async function openHunts() {
	const tabs = (
		await chrome.tabs.query({
			url: chrome.runtime.getManifest().host_permissions,
		})
	).filter(live);
	const results = await Promise.all(
		tabs.filter((t) => belleRoute(t.url)).map(openHunt)
	);
	return {
		tabs,
		open: results.filter((h): h is OpenHunt => h !== undefined),
	};
}
export function choose(
	source: LiveTab,
	saved: Hunt | undefined,
	open: OpenHunt[]
) {
	const choices = new Map(open.map((h) => [huntKey(h.hunt), h.hunt]));
	const local = open.find((h) => h.tab.id === source.id);
	const selected =
		local?.hunt ?? saved ?? (choices.size === 1 ? open[0].hunt : undefined);
	if (selected) {
		choices.set(huntKey(selected), selected);
	}
	return { choices, selected };
}
export function nearest<T extends chrome.tabs.Tab>(
	tabs: T[],
	windowId: number
) {
	return [...tabs].sort(
		(a, b) =>
			Number(b.windowId === windowId) - Number(a.windowId === windowId) ||
			(b.lastAccessed ?? 0) - (a.lastAccessed ?? 0)
	);
}
export async function focus(tab: LiveTab) {
	await chrome.tabs.update(tab.id, { active: true });
	await chrome.windows.update(tab.windowId, { focused: true });
}
