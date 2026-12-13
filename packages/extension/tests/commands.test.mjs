import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { describe } from '../dist/destinations.js';

const origin = 'https://belle-puzzles.com';
const workspace = `${origin}/hunt/g/puzzle/p`;
const original = 'https://hunt.example/p?chapter=1#one';
const sheet =
	'https://docs.google.com/spreadsheets/u/1/d/sheet_1/edit#gid=42&range=D6';
const scope = { name: 'Winter Hunt', owner: 'me', guildId: 'g', huntId: 'h' };
const directory = {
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
let tabs, local, session, deliveries, creations, focused;
function storage(values) {
	return {
		async get(keys) {
			return Object.fromEntries(
				(Array.isArray(keys) ? keys : [keys])
					.filter((k) => k in values)
					.map((k) => [k, values[k]])
			);
		},
		async set(entries) {
			Object.assign(values, entries);
		},
		async remove(key) {
			delete values[key];
		},
	};
}
globalThis.chrome = {
	runtime: {
		getManifest: () => ({
			host_permissions: [`${origin}/*`],
			content_scripts: [{ include_globs: [`${origin}/*`] }],
		}),
	},
};
const { execute, onReady, inspect } = await import('../dist/controller.js');
function tab(id, windowId, url, extra = {}) {
	return { id, windowId, url, ...extra };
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
	chrome.storage = { local: storage(local), session: storage(session) };
	chrome.windows = {
		async update(id) {
			focused.push(['window', id]);
		},
	};
	chrome.tabs = {
		async get(id) {
			const t = tabs.find((t) => t.id === id);
			if (!t) {
				throw Error('No tab with id');
			}
			return t;
		},
		async query(query) {
			return tabs.filter(
				(t) =>
					(!query.url || t.url?.startsWith(origin + '/')) &&
					(query.windowId === undefined ||
						t.windowId === query.windowId)
			);
		},
		async create(params) {
			const t = tab(100 + creations.length, params.windowId, params.url);
			creations.push(t);
			tabs.push(t);
			return t;
		},
		async update(id) {
			focused.push(['tab', id]);
		},
		async sendMessage(id, req) {
			const target = await this.get(id);
			if (req.type === 'directory') {
				return target.directory
					? { ok: true, directory: target.directory }
					: { ok: false };
			}
			assert.equal(req.type, 'draft');
			deliveries.push([id, req]);
			return target.busy
				? { ok: false, error: 'Finish the open editor.' }
				: { ok: true };
		},
	};
});

void test('focuses an existing workspace, without opening its companions', async () => {
	await execute('counterpart', tabs[0]);
	assert.deepEqual(focused, [
		['tab', 2],
		['window', 1],
	]);
	assert.deepEqual(creations, []);
});
void test('uses document ID for a standalone sheet; retains the cell and focuses the other window only on opt-in', async () => {
	local.otherWindows = true;
	await execute('sheet', tabs[0]);
	assert.deepEqual(focused, [
		['tab', 3],
		['window', 2],
	]);
	assert.equal(tabs[2].url, sheet);
	local.otherWindows = false;
	await execute('sheet', tabs[0]);
	assert.equal(creations.length, 1);
	assert.equal(creations[0].windowId, 1);
});
void test('does not focus a tab that has begun navigating elsewhere', async () => {
	tabs[2].windowId = 1;
	tabs[2].pendingUrl = 'https://unrelated.example/';
	await execute('sheet', tabs[0]);
	assert.equal(creations.length, 1);
	assert.deepEqual(focused, []);
});
void test('unreadable tabs are not guessed from tab ID or title', async () => {
	tabs[2].windowId = 1;
	delete tabs[2].url;
	await execute('sheet', tabs[0]);
	assert.equal(creations.length, 1);
});

void test('repeated navigation reuses a workspace while it loads', async () => {
	tabs[1].url = `${origin}/hunt/g`;
	tabs.push(tab(4, 1, workspace, { status: 'loading' }));
	await execute('workspace', tabs[0]);
	assert.deepEqual(creations, []);
	assert.deepEqual(focused, [
		['tab', 4],
		['window', 1],
	]);
});
void test('exact original including fragment, known round and ambiguity', () => {
	assert.deepEqual(
		describe(original + 'x', hunt, directory, 'workspace').enabled,
		['add-puzzle', 'add-round']
	);
	assert.deepEqual(
		describe(directory.rounds[0].url, hunt, directory, 'workspace').enabled,
		[]
	);
	const ambiguous = {
		...directory,
		puzzles: [
			...directory.puzzles,
			{ ...directory.puzzles[0], id: 'p2', name: 'Another' },
		],
	};
	const result = describe(original, hunt, ambiguous, 'workspace');
	assert.match(result.status, /Crossword, Another/);
	assert.deepEqual(result.enabled, []);
});
void test('no original command or counterpart for a puzzle with an unsafe URL', () => {
	const unsafe = {
		...directory,
		puzzles: [
			{ ...directory.puzzles[0], url: 'https://user:pass@bad.example' },
		],
	};
	assert.deepEqual(describe(workspace, hunt, unsafe, 'sheet').enabled, [
		'sheet',
	]);
});
void test('draft handoff uses existing hunt tab across windows and reports a busy editor', async () => {
	tabs[0].url = 'https://hunt.example/new';
	tabs[1].windowId = 2;
	await execute('add-round', tabs[0]);
	assert.deepEqual(deliveries, [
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
	await assert.rejects(
		execute('add-puzzle', tabs[0]),
		/Finish the open editor/
	);
	assert.deepEqual(creations, []);
});
void test('cold handoff opens hunt, consumes draft once and never includes it in the URL', async () => {
	tabs.splice(1);
	tabs[0].url = 'https://hunt.example/new?part=2';
	await execute('add-puzzle', tabs[0]);
	assert.equal(creations[0].url, `${origin}/hunt/g`);
	assert.deepEqual(deliveries, []);
	creations[0].directory = directory;
	await onReady(creations[0].id);
	await onReady(creations[0].id);
	assert.equal(deliveries.length, 1);
	assert.equal(deliveries[0][1].draft.url, tabs[0].url);
	assert.deepEqual(session, {});
});
void test('cold handoff rejects a different signed-in user and expires without delivery', async () => {
	tabs.splice(1);
	tabs[0].url = 'https://hunt.example/new';
	await execute('add-puzzle', tabs[0]);
	creations[0].directory = { ...directory, owner: 'someone else' };
	await assert.rejects(onReady(creations[0].id), /account changed/);
	assert.deepEqual(deliveries, []);
	delete creations[0].directory;
	await execute('add-puzzle', tabs[0]);
	creations[0].directory = directory;
	Object.values(session)[0].expires = 0;
	await assert.rejects(onReady(creations[0].id), /expired/);
	assert.deepEqual(deliveries, []);
});
void test('hunt rotation is not silently selected', async () => {
	tabs[1].directory = { ...directory, huntId: 'new' };
	await assert.rejects(
		execute('workspace', tabs[0]),
		/active hunt or signed-in account has changed/
	);
	assert.equal((await inspect(tabs[0])).hunts.length, 2);
});
