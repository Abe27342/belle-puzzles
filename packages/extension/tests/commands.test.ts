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
			solved: false,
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
