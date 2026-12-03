import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const manifest = JSON.parse(await readFile(new URL('../dist/manifest.json', import.meta.url)));
const probe = await readFile(new URL('../dist/workspace-probe.js', import.meta.url), 'utf8');
const prod = 'https://belle-puzzles.com';
const dev = 'http://localhost:5173';
const hunt = `${dev}/hunt/A%2FB`;
const picker = `${dev}/workspace/A%2FB`;
const ws = picker + '/p%20q';
const puzzle = 'https://puzzles.example/sample';

function harness({ split = false } = {}) {
  const event = () => ({ addListener(fn) { this.fire = fn; } });
  const records = new Map(), created = [], splits = [], unsplits = [], badges = [], titles = [], focused = [];
  let next = 1, capture;
  const area = () => {
    const data = {};
    return {
      async get(k) { return structuredClone({ [k]: data[k] }); },
      async set(obj) { Object.assign(data, structuredClone(obj)); }, async remove(k) { delete data[k]; },
    };
  };
  const get = id => records.get(id) ?? assert.fail(`No tab with id: ${id}`);
  const info = t => ({ id: t.id, index: t.index, windowId: t.windowId, pinned: false, groupId: -1,
    splitViewId: t.splitViewId, pendingUrl: t.pendingUrl, ...(t.granted && { url: t.url }) });
  const add = (url, opts = {}) => {
    const t = { id: next++, index: records.size, windowId: 7, granted: false, splitViewId: -1, url, ...opts };
    for (const other of records.values()) if (other.index >= t.index) other.index++;
    records.set(t.id, t); return t;
  };
  const api = {
    storage: { local: area(), session: area() },
    runtime: { id: 'belle', onMessageExternal: event(), getManifest: () => manifest },
    tabs: {
      onRemoved: event(), async get(id) { return info(get(id)); },
      async remove(id) { close(get(id)); },
      async create(opts) { created.push(opts); return info(add(opts.url, opts)); },
      async update(id, opts) { Object.assign(get(id), opts); if (opts.active) focused.push(id); },
      async move(id, { index }) { get(id).index = index; },
      async sendMessage(id, msg, options) {
        assert.equal(options.frameId, 0);
        if (options.documentId && options.documentId !== get(id).documentId) throw Error('Document changed');
        const location = new URL(get(id).url);
        if (![prod, dev, 'http://localhost:9000', 'http://127.0.0.1:5173'].includes(location.origin)) throw Error('No receiver');
        const onMessage = event();
        vm.runInNewContext(probe, { chrome: { runtime: { id: 'belle', onMessage } }, location });
        let reply;
        onMessage.fire(msg, { id: 'belle' }, v => { reply = v; });
        return reply;
      },
    },
    windows: { async update() {} },
    action: {
      onClicked: event(), async setTitle(t) { titles.push(t); capture?.(); },
      async setBadgeText(b) { badges.push(b); },
    },
    commands: { onCommand: event(), async getAll() { return [{ name: 'switch', shortcut: 'Ctrl+Shift+9' }]; } },
  };
  if (split) {
    api.tabs.createSplit = async ids => {
      assert.equal(ids.length, 2);
      assert.equal(Math.abs(get(ids[0]).index - get(ids[1]).index), 1);
      for (const id of ids) get(id).splitViewId = 18;
      splits.push(ids);
      return 18;
    };
    api.tabs.unsplit = async id => {
      unsplits.push(id);
      for (const t of records.values()) if (t.splitViewId === id) t.splitViewId = -1;
    };
  }
  async function boot() {
    globalThis.chrome = api;
    await import(`../dist/worker.js?${crypto.randomUUID()}`);
  }
  const send = (t, type, fields = {}, sender = {}) => new Promise(resolve => {
    assert.equal(api.runtime.onMessageExternal.fire({ type, ...fields }, {
      tab: info(t), url: t.url, origin: new URL(t.url).origin, frameId: 0, documentId: t.documentId, ...sender,
    }, resolve), true);
  });
  function click(t, command) {
    return new Promise(resolve => {
      capture = () => { capture = undefined; resolve(); };
      if (command) api.commands.onCommand.fire(command, info(t));
      else api.action.onClicked.fire(info(t));
    });
  }
  const close = t => { records.delete(t.id); api.tabs.onRemoved.fire(t.id); };
  return { api, add, get, boot, send, click, close, records, created, focused, badges, titles, splits, unsplits };
}
const ok = { ok: true };
const error = result => { assert.equal(result.ok, false); assert.ok(result.error); };

test('stable extension identity and minimal API permissions', () => {
  const hash = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex').slice(0, 32);
  assert.equal(hash.replace(/./g, c => String.fromCharCode(97 + parseInt(c, 16))), 'jmlophbgjmfbhimachlkkmlimjdeihdo');
  assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.externally_connectable.matches.sort(), ['http://127.0.0.1/*', 'http://localhost/*', `${prod}/*`]);
});

test('checked origins, paths, caller frame, scoped hunt management', async () => {
  const h = harness(); await h.boot();
  for (const base of [prod, dev, 'http://localhost:9000', 'http://127.0.0.1:5173']) {
    assert.equal((await h.send(h.add(base), 'status')).ok, true);
  }
  for (const base of ['http://localhost', 'http://127.0.0.1:9000', 'https://localhost:5173',
    'https://belle-puzzles.com:444', 'https://belle-puzzles.com.example', 'http://belle-puzzles.com']) {
    error(await h.send(h.add(base), 'status'));
  }
  const tab = h.add(hunt);
  for (const sender of [{ frameId: 2 }, { frameId: undefined }, { origin: 'null' }, { tab: undefined }, { id: 'other' }]) {
    error(await h.send(tab, 'setHunt', {}, sender));
  }
  assert.deepEqual(await h.send(tab, 'setHunt', { url: `${prod}/hunt/hijack` }), ok);
  assert.deepEqual(await h.send(tab, 'status'), { ...ok, canSplit: false, switchShortcut: 'Ctrl+Shift+9', activeHunt: hunt });
  assert.equal((await h.send(h.add(prod), 'status')).activeHunt, undefined);
  assert.deepEqual(await h.send(h.add(hunt + 'x'), 'clearHunt'), ok);
  assert.equal((await h.send(tab, 'status')).activeHunt, hunt);
  error(await h.send(h.add(ws), 'setHunt'));
  error(await h.send(h.add(hunt), 'pair', { url: puzzle }));
  error(await h.send(h.add(picker + '/'), 'source'));
  error(await h.send(tab, 'typo'));
  assert.deepEqual(await h.send(tab, 'clearHunt'), ok);
  await h.click(tab);
  assert.equal(h.created.at(-1).url, `${prod}/servers`);
});

test('switch shortcut starts pairing an unpaired tab and subsequently switches without creating a tab', async () => {
  const h = harness(); await h.boot();
  await h.send(h.add(hunt), 'setHunt');
  const url = 'https://puzzles.example/other?private=123#part';
  const source = h.add(url, { granted: true });
  await h.click(source, 'switch');
  assert.deepEqual(h.created, [{ url: picker, active: true, index: source.index + 1, windowId: 7 }]);
  const tab = [...h.records.values()].at(-1);
  assert.deepEqual(await h.send(h.add(picker), 'source'), ok);
  for (const foreign of [`${prod}/workspace/A%2FB`, `${dev}/workspace/another`]) {
    tab.url = foreign; assert.deepEqual(await h.send(tab, 'source'), ok);
  }
  tab.url = picker;
  assert.deepEqual(await h.send(tab, 'source'), { ...ok, sourceUrl: url });
  tab.url = ws;
  assert.deepEqual(await h.send(tab, 'pair', { url: puzzle }), ok);
  assert.equal(source.url, url);
  await h.boot(); // local preferences and the session tab mapping survive a worker restart
  await h.click(source, 'switch');
  assert.equal(h.focused.at(-1), tab.id);
  assert.deepEqual(await h.send(tab, 'switch'), ok);
  assert.equal(h.focused.at(-1), source.id);
  tab.url = picker;
  assert.deepEqual(await h.send(tab, 'source'), ok);
  assert.equal(h.created.length, 1);
});

test('refresh, concurrent mounts, duplicate workspace, closure and explicit restoration', async () => {
  const h = harness(); await h.boot();
  const a = h.add(ws), b = h.add(ws);
  const replies = await Promise.all([a, b, a].map(t => h.send(t, 'pair', { url: puzzle })));
  assert.deepEqual(replies, [ok, ok, ok]);
  assert.equal(h.created.length, 1);
  assert.equal(h.focused.at(-1), a.id);
  assert.ok(!h.records.has(b.id));
  error(await h.send(b, 'switch'));
  let p = [...h.records.values()].at(-1);
  h.close(p);
  await h.send(a, 'pair', { url: puzzle }); // passive refresh
  assert.equal(h.created.length, 1);
  await h.click(a, 'switch');
  assert.equal(h.created.at(-1).url, puzzle);
  p = [...h.records.values()].at(-1);
  h.close(a);
  await h.click(p);
  assert.equal(h.created.at(-1).url, ws);
  const restored = [...h.records.values()].at(-1);
  await h.send(restored, 'pair', { url: puzzle });
  assert.equal(h.created.length, 3);
  h.close(restored); h.close(p);
  await h.send(b, 'status'); // drain queued close events
  assert.deepEqual((await h.api.storage.session.get('mapping')).mapping.pairs, {});
});

test('the same workspace keeps independent pairs in separate windows', async () => {
  const h = harness(); await h.boot();
  const a = h.add(ws), b = h.add(ws, { windowId: 8 });
  await h.send(a, 'pair', { url: puzzle });
  const p = [...h.records.values()].at(-1);
  await h.send(b, 'pair', { url: puzzle });
  const q = [...h.records.values()].at(-1);
  assert.notEqual(p.id, q.id);
  assert.deepEqual(h.created.map(t => t.windowId), [7, 8]);
  const duplicate = h.add(ws, { windowId: 8 });
  await h.send(duplicate, 'pair', { url: puzzle });
  assert.equal(h.records.has(duplicate.id), false);
  assert.equal(h.focused.at(-1), b.id);
  for (const [w, partner] of [[a, p], [b, q]]) {
    assert.deepEqual(await h.send(w, 'switch'), ok);
    assert.equal(h.focused.at(-1), partner.id);
  }
  q.windowId = 7; // Moving a member does not make the other window its new owner.
  await h.click(b);
  assert.equal(h.created.at(-1).windowId, 8);
  assert.notEqual(h.focused.at(-1), q.id);
});

test('rechecks the redundant tab after focus and preserves moved, replaced, or navigating tabs', async () => {
  const h = harness(); await h.boot();
  const w = h.add(ws); await h.send(w, 'pair', { url: puzzle });
  for (const change of [{ url: puzzle }, { url: ws + '2' }, { windowId: 12 }, { pendingUrl: puzzle }, { documentId: 'new' }]) {
    const b = h.add(ws, { documentId: 'original' });
    h.api.windows.update = async () => { Object.assign(b, change); };
    assert.deepEqual(await h.send(b, 'pair', { url: puzzle }), ok);
    assert.ok(h.records.has(b.id));
  }
});

test('a puzzle tab navigating to its own workspace never pairs with itself or a removed launch', async () => {
  for (const keepWorkspace of [true, false]) {
    const h = harness(); await h.boot();
    const first = h.add(ws); await h.send(first, 'pair', { url: puzzle });
    const oldPuzzle = [...h.records.values()].at(-1);
    if (!keepWorkspace) h.close(first);
    oldPuzzle.url = ws;
    await h.send(oldPuzzle, 'pair', { url: puzzle });
    const replacement = [...h.records.values()].at(-1);
    assert.equal(replacement.url, puzzle);
    assert.notEqual(replacement.id, oldPuzzle.id);
    assert.equal(h.records.has(oldPuzzle.id), !keepWorkspace);
    assert.deepEqual(await h.send(keepWorkspace ? first : oldPuzzle, 'switch'), ok);
    assert.equal(h.focused.at(-1), replacement.id);
  }
});

test('pending picker data cannot cross windows when either member moves', async () => {
  for (const move of ['picker', 'source']) {
    const h = harness(); await h.boot();
    await h.send(h.add(hunt), 'setHunt');
    const src = h.add('https://private.example', { granted: true });
    await h.click(src);
    const tab = [...h.records.values()].at(-1);
    (move === 'picker' ? tab : src).windowId = 8;
    assert.deepEqual(await h.send(tab, 'source'), ok);
    tab.url = ws;
    assert.deepEqual(await h.send(tab, 'pair', { url: puzzle }), ok);
    const fresh = [...h.records.values()].at(-1);
    assert.equal(fresh.url, puzzle);
    assert.equal(fresh.windowId, tab.windowId);
    assert.deepEqual(await h.send(tab, 'switch'), ok);
    assert.equal(h.focused.at(-1), fresh.id);
  }
});

test('pending association works without a puzzle URL but never reopens an unsafe source', async () => {
  const h = harness(); await h.boot();
  await h.send(h.add(hunt), 'setHunt');
  const source = h.add('http://puzzle.example/', { granted: true });
  await h.click(source);
  const a = [...h.records.values()].at(-1);
  a.url = ws;
  assert.deepEqual(await h.send(a, 'pair'), ok);
  assert.equal(h.created.length, 1);
  h.close(source);
  error(await h.send(a, 'switch'));
  assert.equal(h.created.length, 1);
  await h.send(a, 'pair', { url: puzzle });
  assert.deepEqual(await h.send(a, 'switch'), ok);
  assert.equal(h.created.at(-1).url, puzzle);
});

test('stale tab IDs are not authoritative after navigation, even without URL access', async () => {
  const h = harness(); await h.boot();
  const a = h.add(ws); await h.send(a, 'pair', { url: puzzle });
  const p = [...h.records.values()].at(-1);
  a.url = picker; // same-document SPA navigation, no tabs.onUpdated URL
  const b = h.add(ws); await h.send(b, 'pair', { url: puzzle });
  await h.click(p);
  assert.equal(h.focused.at(-1), b.id);
  assert.equal(h.created.length, 1);
  b.url = 'https://unrelated.example';
  await h.click(p);
  assert.equal(h.created.at(-1).url, ws);
  assert.equal(b.url, 'https://unrelated.example');
});

test('no pending source: open only the HTTPS puzzle supplied by Belle', async () => {
  const h = harness(); await h.boot();
  const a = h.add(ws);
  for (const url of [undefined, '/relative', 'javascript:1', 'file:///local', 'http://a.example']) {
    error(await h.send(a, 'pair', { url }));
  }
  assert.deepEqual(h.created, []);
  await h.send(a, 'pair', { url: puzzle });
  assert.deepEqual(h.created[0], { url: puzzle, active: false, index: a.index + 1, windowId: 7 });
  error(await h.send(a, 'layout'));
  await h.click(a, 'layout');
  assert.equal(h.badges.at(-1).text, '!');
  assert.match(h.titles.at(-1).title, /does not support split/);
  await h.click(a);
  assert.equal(h.badges.at(-1).text, '');
});

test('native split uses the tab-pair and split-ID signatures; layout sticks only after success', async () => {
  const h = harness({ split: true }); await h.boot();
  const a = h.add(ws);
  assert.equal((await h.send(a, 'status')).canSplit, true);
  await h.send(a, 'pair', { url: puzzle });
  assert.deepEqual(h.splits, []);
  const p = [...h.records.values()].at(-1);
  await h.click(p, 'layout');
  assert.deepEqual(h.splits, [[a.id, p.id]]);
  const b = h.add(ws + '2');
  await h.send(b, 'pair', { url: puzzle });
  assert.equal(h.splits.length, 2);
  await h.send(a, 'layout');
  assert.deepEqual(h.unsplits, [18]);
  h.api.tabs.createSplit = async () => { throw Error('native split rejected'); };
  const failed = await h.send(a, 'layout');
  error(failed); assert.match(failed.error, /native split rejected/);
  assert.equal((await h.api.storage.local.get('layout')).layout, 'full');
  delete h.api.tabs.unsplit;
  assert.equal((await h.send(a, 'status')).canSplit, false);
});
