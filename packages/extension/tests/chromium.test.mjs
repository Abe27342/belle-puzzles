import { spawn } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

// From the repo root, with Node 22+ and BELLE_CHROMIUM pointing to an
// Edge/Chromium executable supporting the CDP Extensions.triggerAction command:
// pnpm --filter @belle-puzzles/extension test:chromium  (includes build:dev)
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const id = 'jmlophbgjmfbhimachlkkmlimjdeihdo';
const hunt = 'http://localhost:5174/hunt/g';
const source = 'https://hunt.example/new-puzzle?part=2#clues';
const title = 'Clues <and> answers';
const busyError = 'Finish the open editor first.';
const directory = {
	owner: 'alice',
	guildId: 'g',
	huntId: 'winter',
	name: 'Winter Hunt',
	revision: 7,
	puzzles: [
		{
			id: 'p',
			name: 'Intro',
			url: 'https://hunt.example/intro',
			solved: true,
		},
	],
	rounds: [{ id: 'r', name: 'Opening', url: 'https://hunt.example/opening' }],
};

// Only the two websites are fixtures. The isolated-world script, toolbar
// gesture/activeTab grant, popup module and service worker come from Chromium.
const fixtures = new Map([
	[
		hunt,
		`<!doctype html><title>Belle | Winter Hunt</title>
		<form hidden><input name="name"><input name="url"></form>
		<script>
		const directory = ${JSON.stringify(directory)};
		let busy = true;
		document.addEventListener('belle-companion-request-v1', event => {
			const req = JSON.parse(event.detail);
			let result = {ok: false, error: 'Unexpected request'};
			if (req.type === 'directory') {
				result = {ok: true, directory};
			} else if (req.type === 'draft' && req.owner === directory.owner &&
				req.guildId === directory.guildId && req.huntId === directory.huntId) {
				if (busy) {
					result = {ok: false, error: ${JSON.stringify(busyError)}};
				} else {
					const form = document.forms[0];
					form.dataset.type = req.draft.createType;
					form.elements.name.value = req.draft.name;
					form.elements.url.value = req.draft.url;
					form.hidden = false;
					result = {ok: true};
				}
			}
			document.dispatchEvent(new CustomEvent('belle-companion-result-v1', {
				detail: JSON.stringify(result)
			}));
		});
		document.dispatchEvent(new CustomEvent('belle-companion-ready-v1'));
		</script>`,
	],
	[source, '<!doctype html><title>Clues &lt;and&gt; answers</title>'],
]);

async function until(description, check) {
	const deadline = Date.now() + 10_000;
	do {
		const value = await check();
		if (value) {
			return value;
		}
		await sleep(50);
	} while (Date.now() < deadline);
	throw new Error(`Timed out waiting for ${description}`);
}

async function connect(url) {
	const ws = new WebSocket(url);
	await new Promise((resolve, reject) => {
		ws.onopen = resolve;
		ws.onerror = reject;
	});
	const pending = new Map();
	let seq = 0;
	function send(method, params = {}, sessionId) {
		return new Promise((resolve, reject) => {
			const id = ++seq;
			pending.set(id, { resolve, reject, method });
			ws.send(JSON.stringify({ id, method, params, sessionId }));
		});
	}
	ws.onclose = () => {
		for (const r of pending.values()) {
			r.reject(Error(`Browser closed during ${r.method}`));
		}
	};
	ws.onmessage = ({ data }) => {
		const { id, error, result, method, params, sessionId } =
			JSON.parse(data);
		if (pending.has(id)) {
			const r = pending.get(id);
			pending.delete(id);
			if (error) {
				r.reject(Error(`${r.method}: ${error.message}`));
			} else {
				r.resolve(result);
			}
		} else if (method === 'Fetch.requestPaused') {
			// Network requests exclude the URL fragment.
			const page = [...fixtures].find(
				([url]) => url.split('#')[0] === params.request.url
			);
			void send(
				'Fetch.fulfillRequest',
				{
					requestId: params.requestId,
					responseCode: page ? 200 : 404,
					responseHeaders: [
						{
							name: 'Content-Type',
							value: 'text/html; charset=utf-8',
						},
					],
					body: Buffer.from(page?.[1] ?? '').toString('base64'),
				},
				sessionId
			).catch(() => {}); // The target may have closed.
		}
	};
	return send;
}

async function browser({ onTestFinished }) {
	const profile = path.join(
		path.dirname(dist),
		`.smoke-profile-${crypto.randomUUID()}`
	);
	await mkdir(profile);
	const child = spawn(
		process.env.BELLE_CHROMIUM,
		[
			'--headless=new',
			'--disable-gpu',
			'--no-first-run',
			'--disable-background-networking',
			'--no-proxy-server',
			'--host-resolver-rules=MAP * ~NOTFOUND',
			'--remote-debugging-port=0',
			'--enable-unsafe-extension-debugging',
			`--user-data-dir=${profile}`,
			`--load-extension=${dist}`,
			`--disable-extensions-except=${dist}`,
			'about:blank',
		],
		{ stdio: 'ignore' }
	);
	const exited = new Promise((resolve) => {
		child.once('error', resolve);
		child.once('exit', (code) =>
			resolve(Error(`Browser exited (${code})`))
		);
	});
	let send;
	onTestFinished(async () => {
		if (send && child.exitCode === null) {
			void send('Browser.close').catch(() => {});
		}
		if (
			!(await Promise.race([exited, sleep(1500, null, { ref: false })]))
		) {
			child.kill();
		}
		await exited;
		await rm(profile, {
			recursive: true,
			force: true,
			maxRetries: 10,
			retryDelay: 200,
		});
	});
	const endpoint = await until('browser debugging endpoint', async () => {
		const file = await Promise.race([
			exited,
			readFile(path.join(profile, 'DevToolsActivePort'), 'utf8').catch(
				() => ''
			),
		]);
		if (file instanceof Error) {
			throw file;
		}
		const [port, route] = file.trim().split(/\r?\n/);
		return route && `ws://127.0.0.1:${port}${route}`;
	});
	send = await connect(endpoint);
	return send;
}

test.skipIf(!process.env.BELLE_CHROMIUM)(
	'toolbar Add hands off the active HTTPS page to the selected Belle hunt',
	{ timeout: 60_000 },
	async (t) => {
		const manifest = JSON.parse(
			await readFile(path.join(dist, 'manifest.json'), 'utf8')
		);
		expect(
			manifest.content_scripts.some((s) =>
				s.include_globs?.includes('http://localhost:5174/*')
			),
			'Run pnpm --filter @belle-puzzles/extension build:dev first'
		).toBeTruthy();
		const send = await browser(t);
		async function attach(targetId) {
			const { sessionId } = await send('Target.attachToTarget', {
				targetId,
				flatten: true,
			});
			return (method, params) => send(method, params, sessionId);
		}
		async function evaluate(remote, expression) {
			const r = await remote('Runtime.evaluate', {
				expression,
				awaitPromise: true,
				returnByValue: true,
			});
			expect(
				r.exceptionDetails,
				r.exceptionDetails?.exception?.description
			).toBe(undefined);
			return r.result.value;
		}
		async function openFixture(url) {
			const { targetId } = await send('Target.createTarget', {
				url: 'about:blank',
			});
			const remote = await attach(targetId);
			await remote('Fetch.enable', {
				patterns: [{ resourceType: 'Document' }],
			});
			await remote('Page.navigate', { url });
			await until(url, () =>
				evaluate(
					remote,
					`location.href === ${JSON.stringify(
						url
					)} && document.readyState === 'complete'`
				)
			);
			return { remote, targetId };
		}
		const puzzle = await openFixture(source);
		const popupUrl = `chrome-extension://${id}/popup.html`;
		const targets = async () =>
			(await send('Target.getTargets')).targetInfos;
		const popupTarget = async () =>
			(await targets()).find((info) => info.url === popupUrl);
		async function openPopup() {
			await send('Target.activateTarget', { targetId: puzzle.targetId });
			const { targetInfos } = await send('Target.getTargets', {
				filter: [{ type: 'tab' }],
			});
			const sourceTab = targetInfos.find((info) => info.url === source);
			expect(
				sourceTab,
				'could not find the source tab target'
			).toBeTruthy();
			await send('Extensions.triggerAction', {
				id,
				targetId: sourceTab.targetId,
			});
			return attach(
				(await until('the real action popup', popupTarget)).targetId
			);
		}
		async function closePopup(remote) {
			await evaluate(remote, 'setTimeout(() => window.close(), 0)');
			await until('popup closing', async () => !(await popupTarget()));
		}
		const fresh = await openPopup();
		await until('fresh install guidance', () =>
			evaluate(
				fresh,
				`document.querySelector('#connect:not([hidden])')?.href === 'https://belle-puzzles.com/servers'`
			)
		);
		await closePopup(fresh);

		const belle = await openFixture(hunt);
		const popup = await openPopup();
		const button = `document.querySelector('[data-command="add-puzzle"]')`;
		await until('an enabled Add command', () =>
			evaluate(popup, `${button}?.matches(':enabled')`)
		);
		expect(
			await evaluate(
				popup,
				`document.querySelector('#hunt').selectedOptions[0].textContent`
			)
		).toBe(directory.name);
		expect(
			await evaluate(popup, `document.querySelector('#tabs').checked`)
		).toBe(false);
		expect(
			await evaluate(
				popup,
				`(async () => {
				const keys = await chrome.commands.getAll();
				return [...document.querySelectorAll('[data-command]')].every(button => {
					const key = keys.find(k => k.name === button.dataset.command);
					return key && button.querySelector('kbd').textContent === (key.shortcut || '');
				});
			})()`
			),
			'display current browser shortcuts, not manifest defaults'
		).toBeTruthy();
		const click = () =>
			evaluate(popup, `setTimeout(() => ${button}.click(), 0)`);
		await click();
		await until('draft rejection visible in popup', () =>
			evaluate(
				popup,
				`document.querySelector('#error').textContent === ${JSON.stringify(
					busyError
				)} && ${button}.matches(':enabled')`
			)
		);
		await evaluate(belle.remote, 'busy = false');
		await click();
		await until('editable draft', () =>
			evaluate(belle.remote, '!document.forms[0].hidden')
		);
		expect(
			await evaluate(
				belle.remote,
				`(() => {
		const f = document.forms[0];
		return {type: f.dataset.type, name: f.elements.name.value, url: f.elements.url.value};
	})()`
			)
		).toEqual({ type: 'puzzle', name: title, url: source });
		await until(
			'popup closing after success',
			async () => !(await popupTarget())
		);
		for (const change of [{ owner: 'bob' }, { huntId: 'spring' }]) {
			await evaluate(
				belle.remote,
				`Object.assign(directory, ${JSON.stringify({
					...directory,
					...change,
				})})`
			);
			const changed = await openPopup();
			await until('scope change warning with commands blocked', () =>
				evaluate(
					changed,
					`
					document.querySelector('#blocked:not([hidden])') &&
					/changed/i.test(document.querySelector('#message').textContent) &&
					!document.querySelector('[data-command]:enabled')
				`
				)
			);
			await closePopup(changed);
		}
	}
);
