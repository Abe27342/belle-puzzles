import { isWorkspaceMessage, type WorkspaceSuccess } from './protocol.js';
import {
	belleOrigin,
	puzzleUrl,
	route,
	type WorkspaceRoute,
} from './routes.js';
import {
	adjacent,
	arrange,
	canSplit,
	currentRoute,
	focus,
	isLiveTab,
	matches,
	member,
	shareSplit,
	tabById,
	type LiveTab,
} from './tabs.js';

type Control = 'switch' | 'layout';
interface Pair {
	windowId: number;
	workspaceUrl: string;
	url: string | null;
	workspace?: number;
	puzzle?: number | null;
}
interface PendingSource {
	hunt: string;
	windowId: number;
	sourceId?: number;
	sourceUrl: string;
}
interface Mapping {
	pairs: Record<string, Pair | undefined>;
	pending: Record<number, PendingSource | undefined>;
}
interface Preferences {
	activeHunt?: string;
	layout?: 'split' | 'full';
}

// Tab IDs outlive service-worker sleeps but not the browser session. Keep
// user preferences separate so restarting Chrome never revives a stale pair.
async function load(): Promise<Mapping> {
	return (
		(await chrome.storage.session.get<{ mapping?: Mapping }>('mapping'))
			.mapping ?? { pairs: {}, pending: {} }
	);
}
function save(mapping: Mapping) {
	return chrome.storage.session.set({ mapping });
}
async function prefersSplit() {
	return (
		canSplit() &&
		(await chrome.storage.local.get<Preferences>('layout')).layout ===
			'split'
	);
}
async function activeHunt() {
	return (await chrome.storage.local.get<Preferences>('activeHunt'))
		.activeHunt;
}
function pairKey(windowId: number, page: WorkspaceRoute) {
	return `${windowId}:${page.key}`;
}
async function pendingSource(
	pending: PendingSource | undefined,
	hunt: string,
	tab: LiveTab
) {
	if (
		!pending ||
		pending.hunt !== hunt ||
		pending.windowId !== tab.windowId ||
		pending.sourceId === tab.id
	)
		return;
	return member(pending.sourceId, tab.windowId);
}
function discardEmptyPair(mapping: Mapping, key: string, pair: Pair) {
	if (pair.workspace == null && pair.puzzle == null)
		delete mapping.pairs[key];
}

async function pairWorkspace(
	mapping: Mapping,
	page: WorkspaceRoute,
	tab: LiveTab,
	requestedUrl?: string,
	documentId?: string
) {
	const key = pairKey(tab.windowId, page);
	const pending = mapping.pending[tab.id];
	const previous = mapping.pairs[key];
	const original = await pendingSource(pending, page.hunt, tab);
	let url =
		requestedUrl === undefined ? previous?.url : puzzleUrl(requestedUrl);
	if (!url && original && pending?.sourceUrl) {
		// A user-selected tab may be paired in place even if its URL cannot be reopened.
		const source = new URL(pending.sourceUrl);
		if (
			source.protocol === 'https:' &&
			!source.username &&
			!source.password
		)
			url = source.href;
	}
	const old = await member(previous?.workspace, tab.windowId);
	const workspace =
		old && old.id !== tab.id && (await matches(old, page)) ? old : tab;
	const eligible = (t?: LiveTab): t is LiveTab =>
		!!t && t.id !== workspace.id && t.id !== tab.id;
	let puzzle = eligible(original)
		? original
		: await member(previous?.puzzle, tab.windowId);
	if (!eligible(puzzle)) puzzle = undefined;
	// A passive refresh should not resurrect a deliberately closed puzzle.
	const refresh =
		previous?.workspace === tab.id && previous.puzzle !== tab.id;
	if (!puzzle && !refresh)
		puzzle = await adjacent(workspace, puzzleUrl(url), false);
	for (const [otherKey, other] of Object.entries(mapping.pairs)) {
		if (!other || otherKey === key) continue;
		for (const role of ['puzzle', 'workspace'] as const) {
			const id = other[role];
			if (
				id != null &&
				(id === tab.id || id === workspace.id || id === puzzle?.id)
			)
				delete other[role];
		}
		discardEmptyPair(mapping, otherKey, other);
	}
	mapping.pairs[key] = {
		windowId: tab.windowId,
		workspaceUrl: page.key,
		url: url ?? null,
		workspace: workspace.id,
		puzzle: puzzle?.id ?? null,
	};
	delete mapping.pending[tab.id];
	await save(mapping);
	if (workspace.id !== tab.id) {
		await focus(workspace);
		// Recheck after focus: a duplicate launch may already have navigated or moved.
		if (
			(await matches(await member(workspace.id, tab.windowId), page)) &&
			(await matches(
				await member(tab.id, tab.windowId),
				page,
				documentId
			))
		) {
			await chrome.tabs.remove(tab.id);
		}
	}
	if (puzzle && !refresh && (await prefersSplit()))
		await arrangePair(mapping.pairs[key], true);
}

async function arrangePair(pair: Pair, split?: boolean) {
	const workspace = await member(pair.workspace, pair.windowId);
	const puzzle = await member(pair.puzzle, pair.windowId);
	if (!workspace || !puzzle) throw new Error('A paired tab moved or closed.');
	const layout = split ?? !shareSplit(workspace, puzzle);
	await arrange(workspace, puzzle, layout);
	return layout;
}

async function control(
	mapping: Mapping,
	tab: LiveTab,
	type: Control,
	requiredKey?: string
) {
	for (const [key, pair] of Object.entries(mapping.pairs)) {
		if (
			!pair ||
			pair.windowId !== tab.windowId ||
			(requiredKey && key !== requiredKey)
		)
			continue;
		const fromWorkspace = pair.workspace === tab.id;
		if (!fromWorkspace && pair.puzzle !== tab.id) continue;
		const page = route(pair.workspaceUrl);
		let workspace = fromWorkspace
			? tab
			: await member(pair.workspace, tab.windowId);
		if (page.kind !== 'workspace' || !(await matches(workspace, page))) {
			delete pair.workspace;
			await save(mapping);
			if (fromWorkspace) return false;
			workspace = undefined;
		}
		if (type === 'layout' && !canSplit())
			throw new Error('This browser does not support split view.');
		let target = fromWorkspace
			? await member(pair.puzzle, tab.windowId)
			: workspace;
		const missing = !target || target.id === tab.id;
		if (!target || target.id === tab.id) {
			target = await adjacent(
				tab,
				fromWorkspace ? puzzleUrl(pair.url) : pair.workspaceUrl,
				true
			);
			pair[fromWorkspace ? 'puzzle' : 'workspace'] = target.id;
			await save(mapping);
		}
		if (type === 'layout') {
			const split = await arrangePair(pair);
			await chrome.storage.local.set({
				layout: split ? 'split' : 'full',
			});
		} else {
			if (missing && (await prefersSplit()))
				await arrangePair(pair, true);
			await focus(target);
		}
		return true;
	}
	return false;
}

export async function handleMessage(
	msg: unknown,
	sender: chrome.runtime.MessageSender
): Promise<WorkspaceSuccess> {
	if (
		sender.id ||
		sender.frameId !== 0 ||
		!isLiveTab(sender.tab) ||
		!sender.url ||
		(sender.documentLifecycle && sender.documentLifecycle !== 'active')
	)
		throw new Error('Expected a top-level Belle page.');
	const initial = route(sender.url);
	if (sender.origin !== initial.origin)
		throw new Error('Sender origin mismatch.');
	if (!isWorkspaceMessage(msg)) throw new Error('Invalid Belle command.');
	const tab = await member(sender.tab.id, sender.tab.windowId);
	if (!tab) throw new Error('The sender tab has moved or closed.');
	if (msg.type === 'status') {
		const hunt = await activeHunt();
		const shortcut = (await chrome.commands.getAll()).find(
			(command) => command.name === 'switch'
		)?.shortcut;
		return {
			ok: true,
			canSplit: canSplit(),
			switchShortcut: shortcut ?? '',
			...(hunt &&
				route(hunt).origin === initial.origin && { activeHunt: hunt }),
		};
	}
	// sender.url can predate history.pushState. Verify identity against the
	// sending document, never a workspace URL supplied in the message.
	const page = await currentRoute(tab.id, sender.documentId);
	if (page.origin !== initial.origin)
		throw new Error('Document origin changed.');
	switch (msg.type) {
		case 'setHunt':
		case 'clearHunt':
			if (page.kind !== 'hunt') throw new Error('Use a hunt page.');
			if (msg.type === 'setHunt')
				await chrome.storage.local.set({ activeHunt: page.hunt });
			else if ((await activeHunt()) === page.hunt)
				await chrome.storage.local.remove('activeHunt');
			break;
		case 'source': {
			if (page.kind !== 'picker') throw new Error('Use the hunt picker.');
			const pending = (await load()).pending[tab.id];
			return {
				ok: true,
				...(pending?.sourceUrl &&
					(await pendingSource(pending, page.hunt, tab)) && {
						sourceUrl: pending.sourceUrl,
					}),
			};
		}
		case 'pair':
			if (page.kind !== 'workspace')
				throw new Error('Use a puzzle workspace.');
			await pairWorkspace(
				await load(),
				page,
				tab,
				msg.url,
				sender.documentId
			);
			break;
		case 'switch':
		case 'layout': {
			if (page.kind !== 'workspace')
				throw new Error('Use a puzzle workspace.');
			const mapping = await load();
			const key = pairKey(tab.windowId, page);
			if (
				mapping.pairs[key]?.workspace !== tab.id ||
				!(await control(mapping, tab, msg.type, key))
			)
				throw new Error('This workspace is not paired.');
			break;
		}
	}
	return { ok: true };
}

export async function handleAction(
	tab: chrome.tabs.Tab | undefined,
	command: Control | 'toolbar'
) {
	if (!isLiveTab(tab)) throw new Error('No active tab.');
	const mapping = await load();
	if (await control(mapping, tab, command === 'layout' ? 'layout' : 'switch'))
		return;
	if (command === 'layout') throw new Error('This tab is not paired.');
	const hunt = await activeHunt();
	if (!hunt) {
		await adjacent(tab, `${belleOrigin}/servers`, true);
		return;
	}
	const page = route(hunt);
	if (page.kind !== 'hunt') throw new Error('Select a Belle hunt again.');
	const picker = await adjacent(tab, page.pickerUrl, true);
	mapping.pending[picker.id] = {
		hunt,
		windowId: tab.windowId,
		sourceId: tab.id,
		sourceUrl: tab.url ?? '',
	};
	await save(mapping);
}
export async function handleRemoval(id: number) {
	const mapping = await load();
	delete mapping.pending[id];
	for (const pending of Object.values(mapping.pending)) {
		if (pending?.sourceId === id) delete pending.sourceId;
	}
	for (const [key, pair] of Object.entries(mapping.pairs)) {
		if (!pair) continue;
		if (pair.workspace === id) delete pair.workspace;
		if (pair.puzzle === id) delete pair.puzzle;
		discardEmptyPair(mapping, key, pair);
	}
	await save(mapping);
}
