import { beforeEach, expect, test, vi } from 'vitest';
import type { CompanionTab, NavigationPreferences } from '../src/hunts';
import type { CompanionDirectory, CompanionRequest } from '../src/protocol';
import { describePageCommands } from '../src/puzzleAssociations';

const origin = 'https://belle-puzzles.com';
const workspace = `${origin}/hunt/g/puzzle/p`;
const original = 'https://hunt.example/p?chapter=1#one';
const sheet =
	'https://docs.google.com/spreadsheets/u/1/d/sheet_1/edit#gid=42&range=D6';
const scope = { name: 'Winter Hunt', owner: 'me', guildId: 'g', huntId: 'h' };
const directory: CompanionDirectory = {
	...scope,
	revision: 1,
	puzzles: [
		{
			id: 'p',
			name: 'Crossword',
			url: original,
			sheetId: 'sheet_1',
		},
	],
	rounds: [{ id: 'r', name: 'Opening', url: 'https://hunt.example/round' }],
};
const hunt = { ...scope, origin };
type TestTab = CompanionTab & {
	directory?: CompanionDirectory;
	busy?: boolean;
};
type DraftRequest = Extract<CompanionRequest, { type: 'draft' }>;
let tabs: TestTab[];
let local: Partial<NavigationPreferences>;
let session: Record<string, { expires: number }>;
let deliveries: [number, DraftRequest][];
let creations: TestTab[];
let focused: ['tab' | 'window', number][];

function storage(values: Record<string, unknown>) {
	return {
		async get(keys: string | string[]) {
			return Object.fromEntries(
				(Array.isArray(keys) ? keys : [keys])
					.filter((k) => k in values)
					.map((k) => [k, values[k]])
			);
		},
		async set(entries: Record<string, unknown>) {
			Object.assign(values, entries);
		},
		async remove(key: string) {
			delete values[key];
		},
	};
}
const runtime = {
	getManifest: () => ({
		host_permissions: [`${origin}/*`],
		content_scripts: [{ include_globs: [`${origin}/*`] }],
	}),
};
// Hunt discovery reads the manifest when its module is loaded.
vi.stubGlobal('chrome', { runtime });
const { executeCommand, handleHuntTabReady, getPopupView } = await import(
	'../src/controller'
);
const { saveNavigationPreferences } = await import('../src/hunts');
function tab(
	id: number,
	windowId: number,
	url?: string,
	extra: Partial<TestTab> = {}
): TestTab {
	return {
		id,
		windowId,
		url,
		index: 0,
		lastAccessed: 0,
		groupId: -1,
		pinned: false,
		incognito: false,
		active: false,
		highlighted: false,
		selected: false,
		frozen: false,
		discarded: false,
		autoDiscardable: true,
		...extra,
	};
}
beforeEach(() => {
	local = { hunt };
	session = {};
	deliveries = [];
	creations = [];
	focused = [];
	tabs = [
		tab(1, 1, original, { title: 'Original title' }),
		tab(2, 1, workspace, { directory }),
		tab(3, 2, sheet),
	];
	vi.stubGlobal('chrome', {
		runtime,
		storage: { local: storage(local), session: storage(session) },
		windows: {
			async update(id: number) {
				focused.push(['window', id]);
			},
		},
		tabs: {
			async get(id: number) {
				const t = tabs.find((t) => t.id === id);
				if (!t) {
					throw Error('No tab with id');
				}
				return t;
			},
			async query(query: chrome.tabs.QueryInfo) {
				return tabs.filter(
					(t) =>
						(!query.url || t.url?.startsWith(origin + '/')) &&
						(query.windowId === undefined ||
							t.windowId === query.windowId)
				);
			},
			async create(params: chrome.tabs.CreateProperties) {
				const t = tab(
					100 + creations.length,
					params.windowId ?? 1,
					params.url
				);
				creations.push(t);
				tabs.push(t);
				return t;
			},
			async update(id: number) {
				focused.push(['tab', id]);
			},
			async sendMessage(id: number, req: CompanionRequest) {
				const target = await this.get(id);
				if (req.type === 'directory') {
					expect(req).toEqual({ type: 'directory' });
					return target.directory
						? { ok: true, directory: target.directory }
						: { ok: false };
				}
				expect(req.type).toBe('draft');
				deliveries.push([id, req]);
				return target.busy
					? { ok: false, error: 'Finish the open editor.' }
					: { ok: true };
			},
		},
	});
});

test('focuses an existing workspace, without opening its companions', async () => {
	await executeCommand('counterpart', tabs[0]);
	expect(focused).toEqual([
		['tab', 2],
		['window', 1],
	]);
	expect(creations).toEqual([]);
});
test('uses document ID for a standalone sheet; retains the cell and focuses the other window only on opt-in', async () => {
	local.otherWindows = true;
	await executeCommand('sheet', tabs[0]);
	expect(focused).toEqual([
		['tab', 3],
		['window', 2],
	]);
	expect(tabs[2].url).toBe(sheet);
	local.otherWindows = false;
	await executeCommand('sheet', tabs[0]);
	expect(creations.length).toBe(1);
	expect(creations[0].windowId).toBe(1);
});
test('does not focus a tab that has begun navigating elsewhere', async () => {
	tabs[2].windowId = 1;
	tabs[2].pendingUrl = 'https://unrelated.example/';
	await executeCommand('sheet', tabs[0]);
	expect(creations.length).toBe(1);
	expect(focused).toEqual([]);
});
test('unreadable tabs are not guessed from tab ID or title', async () => {
	tabs[2].windowId = 1;
	delete tabs[2].url;
	await executeCommand('sheet', tabs[0]);
	expect(creations.length).toBe(1);
});

test('repeated navigation reuses a workspace while it loads', async () => {
	tabs[1].url = `${origin}/hunt/g`;
	tabs.push(tab(4, 1, workspace, { status: 'loading' }));
	await executeCommand('workspace', tabs[0]);
	expect(creations).toEqual([]);
	expect(focused).toEqual([
		['tab', 4],
		['window', 1],
	]);
});
test('exact original including fragment, known round and ambiguity', () => {
	expect(
		describePageCommands(original + 'x', hunt, directory, 'workspace')
			.enabled
	).toEqual(['add-puzzle', 'add-round']);
	expect(
		describePageCommands(
			directory.rounds[0].url,
			hunt,
			directory,
			'workspace'
		).enabled
	).toEqual([]);
	const ambiguous = {
		...directory,
		puzzles: [
			...directory.puzzles,
			{ ...directory.puzzles[0], id: 'p2', name: 'Another' },
		],
	};
	const result = describePageCommands(original, hunt, ambiguous, 'workspace');
	expect(result.status).toMatch(/Crossword, Another/);
	expect(result.enabled).toEqual([]);
});
test('no original command or counterpart for a puzzle with an unsafe URL', () => {
	const unsafe = {
		...directory,
		puzzles: [
			{ ...directory.puzzles[0], url: 'https://user:pass@bad.example' },
		],
	};
	expect(
		describePageCommands(workspace, hunt, unsafe, 'sheet').enabled
	).toEqual(['sheet']);
});
test('draft handoff uses existing hunt tab across windows and reports a busy editor', async () => {
	tabs[0].url = 'https://hunt.example/new';
	tabs[1].windowId = 2;
	await executeCommand('add-round', tabs[0]);
	expect(deliveries).toEqual([
		[
			2,
			{
				type: 'draft',
				owner: 'me',
				guildId: 'g',
				huntId: 'h',
				draft: {
					createType: 'round',
					name: 'Original title',
					url: 'https://hunt.example/new',
				},
			},
		],
	]);
	tabs[1].busy = true;
	await expect(executeCommand('add-puzzle', tabs[0])).rejects.toThrow(
		/Finish the open editor/
	);
	expect(creations).toEqual([]);
});
test('cold handoff opens hunt, consumes draft once and never includes it in the URL', async () => {
	tabs.splice(1);
	tabs[0].url = 'https://hunt.example/new?part=2';
	await executeCommand('add-puzzle', tabs[0]);
	expect(creations[0].url).toBe(`${origin}/hunt/g`);
	expect(deliveries).toEqual([]);
	creations[0].directory = directory;
	await handleHuntTabReady(creations[0].id);
	await handleHuntTabReady(creations[0].id);
	expect(deliveries.length).toBe(1);
	expect(deliveries[0][1].draft.url).toBe(tabs[0].url);
	expect(session).toEqual({});
});
test('cold handoff rejects a different signed-in user and expires without delivery', async () => {
	tabs.splice(1);
	tabs[0].url = 'https://hunt.example/new';
	await executeCommand('add-puzzle', tabs[0]);
	creations[0].directory = { ...directory, owner: 'someone else' };
	await expect(handleHuntTabReady(creations[0].id)).rejects.toThrow(
		/account changed/
	);
	expect(deliveries).toEqual([]);
	delete creations[0].directory;
	await executeCommand('add-puzzle', tabs[0]);
	creations[0].directory = directory;
	Object.values(session)[0].expires = 0;
	await expect(handleHuntTabReady(creations[0].id)).rejects.toThrow(
		/expired/
	);
	expect(deliveries).toEqual([]);
});
test('hunt rotation is not silently selected', async () => {
	tabs[1].directory = { ...directory, huntId: 'new' };
	await expect(executeCommand('workspace', tabs[0])).rejects.toThrow(
		/active hunt or signed-in account has changed/
	);
	expect((await getPopupView(tabs[0])).hunts.length).toBe(2);
});

function nativeSplit() {
	const calls: ['move' | 'split' | 'unsplit', ...number[]][] = [];
	tabs.forEach((tab, index) =>
		Object.assign(tab, {
			index,
			splitViewId: -1,
			pinned: false,
			groupId: -1,
		})
	);
	Object.assign(chrome.tabs, {
		async move(id: number, { index }: chrome.tabs.MoveProperties) {
			calls.push(['move', id, index]);
			return chrome.tabs.get(id);
		},
	});
	chrome.tabs.createSplit = async (pair) => {
		calls.push(['split', ...pair]);
		for (const id of pair) {
			(await chrome.tabs.get(id)).splitViewId = 0;
		}
		return 0;
	};
	chrome.tabs.unsplit = async (id) => {
		calls.push(['unsplit', id]);
		for (const tab of tabs.filter((tab) => tab.splitViewId === id)) {
			tab.splitViewId = -1;
		}
	};
	return calls;
}

test('splits the original and its preferred workspace, with the puzzle on the left by default', async () => {
	const calls = nativeSplit();
	expect((await getPopupView(tabs[0])).sheetSide).toBe('right');
	expect(
		(await getPopupView(tabs[0])).enabled.includes('split')
	).toBeTruthy();
	await executeCommand('split', tabs[0]);
	expect(calls).toEqual([['split', 1, 2]]);
	expect(creations).toEqual([]);
});
test('the left-hand preference persists and reuses a nonadjacent sheet without reloading it', async () => {
	const calls = nativeSplit();
	tabs[2].windowId = 1;
	await saveNavigationPreferences({ sheetSide: 'left', preferred: 'sheet' });
	expect((await getPopupView(tabs[0])).sheetSide).toBe('left');
	await executeCommand('split', tabs[0]);
	expect(calls).toEqual([
		['move', 3, 0],
		['split', 3, 1],
	]);
	expect(tabs[2].url).toBe(sheet);
});
test('from the sheet, creates the original on its left without moving a tab across windows', async () => {
	nativeSplit();
	local.otherWindows = true;
	let params: chrome.tabs.CreateProperties | undefined;
	chrome.tabs.create = async (p) => {
		params = p;
		return tab(200, 2, p.url);
	};
	await executeCommand('split', tabs[2]);
	expect(params).toEqual({
		url: original,
		windowId: 2,
		index: tabs[2].index,
		active: false,
		splitWithTabId: 3,
	});
});
test('repeated gestures toggle the live split and apply side changes on the next split', async () => {
	const calls = nativeSplit();
	const invokingTab = { ...tabs[1] };
	await executeCommand('split', invokingTab);
	await saveNavigationPreferences({ sheetSide: 'left' });
	await executeCommand('split', invokingTab);
	expect(calls).toEqual([
		['split', 1, 2],
		['unsplit', 0],
	]);
	await executeCommand('split', invokingTab);
	expect(calls).toEqual([
		['split', 1, 2],
		['unsplit', 0],
		['move', 1, 1],
		['split', 2, 1],
	]);
	expect(creations).toEqual([]);
});
test('can separate an unrelated split without readable URLs, a hunt, or tab discovery', async () => {
	const calls = nativeSplit();
	delete local.hunt;
	tabs[0].url = tabs[1].url = undefined;
	tabs[0].splitViewId = tabs[1].splitViewId = 7;
	expect((await getPopupView(tabs[0])).enabled).toEqual(['split']);
	await executeCommand('split', tabs[0]);
	expect(calls).toEqual([['unsplit', 7]]);
	expect(focused).toEqual([
		['tab', 1],
		['window', 1],
	]);
	expect(creations).toEqual([]);
	expect(session).toEqual({});
	expect((await getPopupView(tabs[0])).enabled).toEqual([]);
});
test('does not disturb a different split or change group or pin state', async () => {
	const calls = nativeSplit();
	for (const change of [
		{ splitViewId: 12 },
		{ groupId: 2 },
		{ pinned: true },
	]) {
		Object.assign(
			tabs[1],
			{ splitViewId: -1, groupId: -1, pinned: false },
			change
		);
		await expect(executeCommand('split', tabs[0])).rejects.toThrow(
			/group and pin state/
		);
	}
	expect(calls).toEqual([]);
	expect(creations).toEqual([]);
});
test('requires both URLs and browser support; unsupported cold commands never open a hunt', async () => {
	expect(
		!(await getPopupView(tabs[0])).enabled.includes('split')
	).toBeTruthy();
	tabs.splice(1);
	await expect(executeCommand('split', tabs[0])).rejects.toThrow(
		/Chrome 155/
	);
	expect(creations).toEqual([]);
	nativeSplit();
	tabs.push(
		tab(2, 1, workspace, {
			directory: {
				...directory,
				puzzles: [{ ...directory.puzzles[0], sheetId: undefined }],
			},
		})
	);
	expect(
		!(await getPopupView(tabs[0])).enabled.includes('split')
	).toBeTruthy();
});
