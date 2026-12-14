import {
	huntIdentityKey,
	huntOverviewUrl,
	type HuntIdentity,
} from './huntIdentity.js';
import type { MenuPreferencesRequest, PopupView } from './menu.js';
import { isCompanionDirectory, type CompanionDirectory } from './protocol.js';

/**
 * Any non-incognito tab with an ID. A command can start on an original puzzle
 * page, a standalone Google Sheet, a Belle page, or an unrelated page. The
 * companion also uses this type for tabs it may focus or reuse. Chrome can
 * supply the tab ID even when it withholds the URL.
 */
export type CompanionTab = chrome.tabs.Tab & { id: number };
/**
 * A Belle tab whose top-level bridge returned a hunt directory for the guild
 * in its URL. Discovery can find tabs for several hunts; selection determines
 * which hunt's directory a command uses.
 */
export interface ConnectedHuntTab {
	tab: CompanionTab;
	hunt: HuntIdentity;
	directory: CompanionDirectory;
}
/** Local hunt selection and tab-reuse preferences; a saved hunt need not still be open. */
export interface NavigationPreferences {
	hunt?: HuntIdentity;
	preferred: 'workspace' | 'sheet';
	sheetSide: PopupView['sheetSide'];
	otherWindows: boolean;
}
/** Apply defaults for settings the user has not saved yet. */
export async function loadNavigationPreferences(): Promise<NavigationPreferences> {
	return {
		preferred: 'workspace',
		sheetSide: 'right',
		otherWindows: false,
		...(await chrome.storage.local.get<Partial<NavigationPreferences>>([
			'preferred',
			'sheetSide',
			'otherWindows',
			'hunt',
		])),
	};
}
/** Save the hunt identity verified by the connected tab's bridge. */
export function saveConnectedHuntSelection({ hunt }: ConnectedHuntTab) {
	return chrome.storage.local.set({ hunt });
}
/** Persist supplied settings; a newly selected hunt must still be connected. */
export async function saveNavigationPreferences(
	request: Omit<MenuPreferencesRequest, 'type'>
) {
	if (request.hunt !== undefined) {
		const { open } = await discoverHuntTabs();
		const selected = open.find(
			({ hunt }) => huntIdentityKey(hunt) === request.hunt
		);
		if (!selected) {
			throw new Error('That hunt is no longer open.');
		}
		await saveConnectedHuntSelection(selected);
	}
	if (request.preferred === 'workspace' || request.preferred === 'sheet') {
		await chrome.storage.local.set({ preferred: request.preferred });
	}
	if (typeof request.otherWindows === 'boolean') {
		await chrome.storage.local.set({ otherWindows: request.otherWindows });
	}
	if (request.sheetSide === 'left' || request.sheetSide === 'right') {
		await chrome.storage.local.set({ sheetSide: request.sheetSide });
	}
}
/** Exclude incognito tabs and tab records without an addressable ID. */
export function isUsableTab(tab: chrome.tabs.Tab): tab is CompanionTab {
	return tab.id !== undefined && !tab.incognito;
}
const origins = new Set(
	chrome.runtime
		.getManifest()
		.content_scripts?.[0].include_globs?.map(
			(pattern) => new URL(pattern).origin
		)
);
/** Recognize overview and puzzle routes only on Belle origins enabled for this build. */
export function parseBelleHuntUrl(address?: string) {
	if (!address || !URL.canParse(address)) {
		return undefined;
	}
	const url = new URL(address);
	return origins.has(url.origin) &&
		/^\/hunt\/[^/]+(?:\/puzzle\/[^/]+)?\/?$/.test(url.pathname)
		? url
		: undefined;
}
/** Match the origin and guild route, not the signed-in account or active hunt ID. */
export function isHuntRouteForGuild(
	address: string | undefined,
	hunt: HuntIdentity
) {
	const url = parseBelleHuntUrl(address);
	return (
		!!url &&
		(url.origin + url.pathname).replace(/\/$/, '').split('/puzzle/')[0] ===
			huntOverviewUrl(hunt)
	);
}
/** Navigation or extension reload can remove the content-script receiver between query and send. */
function isTabOrBridgeUnavailable(error: unknown) {
	return (
		error instanceof Error &&
		/Receiving end does not exist|No tab with id|message port closed|tab was closed/i.test(
			error.message
		)
	);
}
/** Ask the top frame for its directory. Unready pages are skipped; incompatible replies are errors. */
export async function readHuntFromTab(
	tab: CompanionTab
): Promise<ConnectedHuntTab | undefined> {
	const route = parseBelleHuntUrl(tab.url);
	if (!route || (tab.pendingUrl && tab.pendingUrl !== tab.url)) {
		return;
	}
	let reply;
	try {
		reply = await chrome.tabs.sendMessage(
			tab.id,
			{ type: 'directory', format: 'navigation' },
			{ frameId: 0 }
		);
	} catch (error) {
		if (!isTabOrBridgeUnavailable(error)) {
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
	if (isHuntRouteForGuild(tab.url, hunt)) {
		return { tab, directory, hunt };
	}
}
/** Keep both candidate Belle tabs (including loading ones) and the subset with verified directories. */
export async function discoverHuntTabs() {
	const tabs = (
		await chrome.tabs.query({
			url: chrome.runtime.getManifest().host_permissions,
		})
	).filter(isUsableTab);
	const results = await Promise.all(
		tabs.filter((t) => parseBelleHuntUrl(t.url)).map(readHuntFromTab)
	);
	return {
		tabs,
		open: results.filter((h): h is ConnectedHuntTab => h !== undefined),
	};
}
/** Prefer the invoking tab's hunt, then the saved selection, then a single unambiguous open hunt. */
export function selectHunt(
	source: CompanionTab,
	saved: HuntIdentity | undefined,
	open: ConnectedHuntTab[]
) {
	const choices = new Map(open.map((h) => [huntIdentityKey(h.hunt), h.hunt]));
	const local = open.find((h) => h.tab.id === source.id);
	const selected =
		local?.hunt ?? saved ?? (choices.size === 1 ? open[0].hunt : undefined);
	if (selected) {
		choices.set(huntIdentityKey(selected), selected);
	}
	return { choices, selected };
}
/** Search the source window first; within each set of candidates prefer the most recently used tab. */
export function prioritizeTabs<T extends chrome.tabs.Tab>(
	tabs: T[],
	windowId: number
) {
	return [...tabs].sort(
		(a, b) =>
			Number(b.windowId === windowId) - Number(a.windowId === windowId) ||
			(b.lastAccessed ?? 0) - (a.lastAccessed ?? 0)
	);
}
/** Activate the tab and bring its window forward without navigating or reloading it. */
export async function focusTab(tab: CompanionTab) {
	await chrome.tabs.update(tab.id, { active: true });
	await chrome.windows.update(tab.windowId, { focused: true });
}
