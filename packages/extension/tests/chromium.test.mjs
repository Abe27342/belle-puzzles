import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

// Optional real-browser smoke test. All Belle responses are supplied via CDP;
// no development server, real puzzle site, or existing browser profile is used.
test('unpacked Chromium extension responds to actual external page messages',
  { skip: !process.env.BELLE_CHROMIUM, timeout: 30000 }, async t => {
    const root = fileURLToPath(new URL('../dist', import.meta.url));
    const profile = path.join(path.dirname(root), `.test-profile-${crypto.randomUUID()}`);
    await mkdir(profile);
    const child = spawn(process.env.BELLE_CHROMIUM, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
      `--load-extension=${root}`, `--disable-extensions-except=${root}`, 'about:blank',
    ], { stdio: 'ignore' });
    const exited = new Promise(resolve => {
      child.once('error', resolve);
      child.once('exit', resolve);
    });
    let remote;
    t.after(async () => {
      try { await remote?.('Browser.close'); } catch {}
      if (child.exitCode == null && child.signalCode == null) child.kill();
      await exited;
      await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    });
    let port;
    for (let i = 0; i < 80 && !port; ++i) {
      try { port = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; }
      catch { await sleep(100); }
    }
    assert.ok(port, 'browser did not start a debugging endpoint');
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let seq = 0;
    const requests = new Map();
    remote = (method, params = {}) => new Promise((resolve, reject) => {
      requests.set(++seq, { resolve, reject });
      ws.send(JSON.stringify({ id: seq, method, params }));
    });
    ws.onclose = () => { for (const r of requests.values()) r.reject(Error('Browser closed.')); };
    ws.onmessage = ({ data }) => {
      const { id, result, error, method, params } = JSON.parse(data);
      if (id) {
        const r = requests.get(id);
        requests.delete(id);
        if (error) r.reject(Error(error.message)); else r.resolve(result);
      } else if (method === 'Fetch.requestPaused') {
        void remote('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'text/html' }], body: btoa('<title>Belle fixture</title>') });
      }
    };
    await remote('Fetch.enable', { patterns: [{ urlPattern: 'http://localhost:9000/*' }] });
    const hunt = 'http://localhost:9000/hunt/g';
    await remote('Page.navigate', { url: hunt });
    async function evaluate(expression) {
      const r = await remote('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      assert.equal(r.exceptionDetails, undefined, r.exceptionDetails?.exception?.description);
      return r.result.value;
    }
    for (let i = 0; i < 60 && !await evaluate(`location.href === '${hunt}' && document.readyState === 'complete'`); i++) {
      await sleep(100);
    }
    const msg = (type, fields = {}) => evaluate(`new Promise((resolve, reject) =>
      chrome.runtime.sendMessage('jmlophbgjmfbhimachlkkmlimjdeihdo', ${JSON.stringify({ type, ...fields })},
        response => chrome.runtime.lastError ? reject(Error(chrome.runtime.lastError.message)) : resolve(response)))`);
    assert.deepEqual(await msg('setHunt'), { ok: true });
    const status = await msg('status');
    assert.equal(status.activeHunt, hunt);
    assert.equal(typeof status.canSplit, 'boolean');
    await evaluate("history.pushState(null, '', '/workspace/g/p')");
    assert.deepEqual(await msg('pair', { url: 'https://puzzle.invalid/' }), { ok: true });
    assert.deepEqual(await msg('switch'), { ok: true });
    t.diagnostic(`Native split API available: ${status.canSplit}`);
    if (status.canSplit) {
      assert.deepEqual(await msg('layout'), { ok: true });
      assert.deepEqual(await msg('layout'), { ok: true });
    }
    await evaluate("history.pushState(null, '', '/servers')");
    assert.equal((await msg('switch')).ok, false);
  });
