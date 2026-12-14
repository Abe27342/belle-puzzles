import { spawn } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type TestContext } from 'vitest';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { ProtocolMapping } from 'devtools-protocol/types/protocol-mapping';
import type { CompanionDirectory } from '../src/protocol';

// From the repo root, with Node 22+ and BELLE_CHROMIUM pointing to an
// Edge/Chromium executable supporting the CDP Extensions.triggerAction command:
// pnpm --filter @belle-puzzles/extension test:chromium
const testDist = fileURLToPath(new URL('./dist/', import.meta.url));
const prodDist = path.join(testDist, 'prod');
const devDist = path.join(testDist, 'dev');
const prodId = 'jmlophbgjmfbhimachlkkmlimjdeihdo';
const devId = 'hajldobljdmjcohgdkenjmjkobmlcfdf';
const hunt = 'http://localhost:5174/hunt/g';
const source = 'https://hunt.example/new-puzzle?part=2#clues';
const title = 'Clues <and> answers';
const busyError = 'Finish the open editor first.';
const directory: CompanionDirectory = {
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
const huntPage = `<!doctype html><title>Belle | Winter Hunt</title>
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
		</script>`;
const workspace = `${hunt}/puzzle/p`;
const fixtures = new Map([
	[hunt, huntPage],
	[workspace, huntPage],
	[source, '<!doctype html><title>Clues &lt;and&gt; answers</title>'],
]);

async function until<T>(
	description: string,
	check: () => Promise<T>,
	timeoutMs = 10_000
) {
	const deadline = Date.now() + timeoutMs;
	do {
		const value = await check();
		if (value) {
			return value;
		}
		await sleep(50);
	} while (Date.now() < deadline);
	throw new Error(`Timed out waiting for ${description}`);
}

type Commands = ProtocolMapping.Commands;
type SendCommand = <M extends keyof Commands>(
	method: M,
	...params: Commands[M]['paramsType']
) => Promise<Commands[M]['returnType']>;

async function connect(url: string) {
	const ws = new WebSocket(url);
	await new Promise((resolve, reject) => {
		ws.onopen = resolve;
		ws.onerror = reject;
	});
	const pending = new Map<
		number,
		{
			resolve: (result: unknown) => void;
			reject: (error: Error) => void;
			method: keyof Commands;
		}
	>();
	let seq = 0;
	function sender(sessionId?: string): SendCommand {
		return <M extends keyof Commands>(
			method: M,
			...[params]: Commands[M]['paramsType']
		) =>
			new Promise<Commands[M]['returnType']>((resolve, reject) => {
				const id = ++seq;
				// CDP correlates the untagged result with its command by request ID.
				pending.set(id, {
					resolve: (result) =>
						resolve(result as Commands[M]['returnType']),
					reject,
					method,
				});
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
		const r = pending.get(id);
		if (r) {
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
			void sender(sessionId)('Fetch.fulfillRequest', {
				requestId: params.requestId,
				responseCode: page ? 200 : 404,
				responseHeaders: [
					{
						name: 'Content-Type',
						value: 'text/html; charset=utf-8',
					},
				],
				body: Buffer.from(page?.[1] ?? '').toString('base64'),
			}).catch(() => {}); // The target may have closed.
		}
	};
	return { send: sender(), sender };
}

async function browser({ onTestFinished }: TestContext) {
	const executable = process.env.BELLE_CHROMIUM;
	if (!executable) {
		throw new Error('Set BELLE_CHROMIUM to the browser executable.');
	}
	const profile = path.join(
		testDist,
		`.smoke-profile-${crypto.randomUUID()}`
	);
	await mkdir(profile);
	const child = spawn(
		executable,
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
			`--load-extension=${prodDist},${devDist}`,
			`--disable-extensions-except=${prodDist},${devDist}`,
			'about:blank',
		],
		{ stdio: ['ignore', 'ignore', 'pipe'] }
	);
	let stderr = '';
	child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
		stderr = (stderr + chunk).slice(-8192);
	});
	const exited = new Promise<Error>((resolve) => {
		child.once('error', resolve);
		child.once('close', (code, signal) =>
			resolve(
				Error(`Browser exited (${signal ?? code}): ${stderr.trim()}`)
			)
		);
	});
	let connection: Awaited<ReturnType<typeof connect>> | undefined;
	onTestFinished(async () => {
		if (connection && child.exitCode === null) {
			void connection.send('Browser.close').catch(() => {});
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
	// A cold browser launch on a hosted runner can take longer than a UI interaction.
	const endpoint = await until(
		'browser debugging endpoint',
		async () => {
			const file = await Promise.race([
				exited,
				readFile(
					path.join(profile, 'DevToolsActivePort'),
					'utf8'
				).catch((error: NodeJS.ErrnoException) => {
					if (error.code === 'ENOENT') {
						return '';
					}
					throw error;
				}),
			]);
			if (file instanceof Error) {
				throw file;
			}
			const [port, route] = file.trim().split(/\r?\n/);
			return route && `ws://127.0.0.1:${port}${route}`;
		},
		45_000
	);
	connection = await connect(endpoint);
	return connection;
}

async function setupBrowser(t: TestContext) {
	const manifest: chrome.runtime.ManifestV3 = JSON.parse(
		await readFile(path.join(devDist, 'manifest.json'), 'utf8')
	);
	expect(
		manifest.content_scripts?.some((s) =>
			s.include_globs?.includes('http://localhost:5174/*')
		),
		'The browser test build must enable the local Belle fixture.'
	).toBeTruthy();
	const { send, sender } = await browser(t);
	async function attach(targetId: string) {
		const { sessionId } = await send('Target.attachToTarget', {
			targetId,
			flatten: true,
		});
		return sender(sessionId);
	}
	async function evaluate<T = unknown>(
		remote: SendCommand,
		expression: string
	): Promise<T> {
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
	async function openFixture(url: string) {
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
	const targets = async () => (await send('Target.getTargets')).targetInfos;
	const popupTarget = async (id = devId) =>
		(await targets()).find(
			(info) => info.url === `chrome-extension://${id}/popup.html`
		);
	async function openPopup(id = devId) {
		await send('Target.activateTarget', { targetId: puzzle.targetId });
		const { targetInfos } = await send('Target.getTargets', {
			filter: [{ type: 'tab' }],
		});
		const sourceTab = targetInfos.find((info) => info.url === source);
		expect.assert(sourceTab, 'could not find the source tab target');
		await send('Extensions.triggerAction', {
			id,
			targetId: sourceTab.targetId,
		});
		const remote = await attach(
			(
				await until('the real action popup', () => popupTarget(id))
			).targetId
		);
		// Chromium can expose the popup target before its extension document has committed.
		await until('the popup extension context', () =>
			evaluate(
				remote,
				`globalThis.chrome?.runtime?.id === ${JSON.stringify(id)}`
			)
		);
		return remote;
	}
	async function closePopup(remote: SendCommand, id = devId) {
		await evaluate(remote, 'setTimeout(() => window.close(), 0)');
		await until('popup closing', async () => !(await popupTarget(id)));
	}
	return {
		attach,
		targets,
		evaluate,
		openFixture,
		openPopup,
		closePopup,
		popupTarget,
	};
}

test('packages the site icons in production and the DEV artwork in development', async () => {
	for (const [dir, iconSource] of [
		[prodDist, '../../site/public/'],
		[devDist, '../dev-icons/'],
	]) {
		const manifest: chrome.runtime.ManifestV3 = JSON.parse(
			await readFile(path.join(dir, 'manifest.json'), 'utf8')
		);
		const toolbar = manifest.action?.default_icon;
		expect.assert(toolbar && typeof toolbar === 'object');
		expect.assert(manifest.icons);
		for (const size of [16, 32]) {
			expect(toolbar[size]).toBe(`favicon-${size}x${size}.png`);
			expect(toolbar[size]).toBe(manifest.icons[size]);
		}
		for (const file of Object.values(manifest.icons)) {
			expect(await readFile(path.join(dir, file))).toEqual(
				await readFile(new URL(iconSource + file, import.meta.url))
			);
		}
	}
});

test(
	'toolbar Add hands off the active HTTPS page to the selected Belle hunt',
	{ timeout: 60_000 },
	async (t) => {
		const { evaluate, openFixture, openPopup, closePopup, popupTarget } =
			await setupBrowser(t);
		const production = await openPopup(prodId);
		expect(
			await evaluate(
				production,
				'chrome.runtime.getManifest().host_permissions'
			)
		).toEqual(['https://belle-puzzles.com/*']);
		await closePopup(production, prodId);
		const fresh = await openPopup();
		expect(await evaluate(fresh, 'chrome.runtime.getManifest().name')).toBe(
			'Belle Puzzles (DEV)'
		);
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

test(
	'toggles native split and reapplies sheet side to the same two tabs',
	{ timeout: 60_000 },
	async (t) => {
		const {
			attach,
			targets,
			evaluate,
			openFixture,
			openPopup,
			closePopup,
			popupTarget,
		} = await setupBrowser(t);
		const belle = await openFixture(hunt);
		const partner = await openFixture(workspace);
		for (const target of [belle, partner]) {
			await evaluate(
				target.remote,
				`Object.assign(directory,${JSON.stringify(
					directory
				)}); Object.assign(directory.puzzles[0],{url:${JSON.stringify(
					source
				)},sheetId:'sheet_1'});`
			);
		}
		const menu = await openPopup();
		const workerTarget = (await targets()).find(
			(info) =>
				info.type === 'service_worker' &&
				info.url === `chrome-extension://${devId}/worker.js`
		);
		expect.assert(
			workerTarget,
			'could not find the extension service worker'
		);
		const worker = await attach(workerTarget.targetId);
		const splitButton = `document.querySelector('[data-command="split"]')`;
		async function layout() {
			return evaluate<{
				left: 'puzzle' | 'sheet';
				page: number;
				sheet: number;
			} | null>(
				worker,
				`(async () => {
					const tabs = await chrome.tabs.query({});
					const page = tabs.find(t => t.url === ${JSON.stringify(source)});
					const sheet = tabs.find(t => t.url === ${JSON.stringify(workspace)});
					return page?.splitViewId >= 0 && sheet?.splitViewId === page.splitViewId ?
						{left:page.index < sheet.index ? 'puzzle':'sheet', page:page.id, sheet:sheet.id} : null;
				})()`
			);
		}
		await until('recognized puzzle', () =>
			evaluate(
				menu,
				`document.querySelector('[data-command="workspace"]:enabled') !== null`
			)
		);
		if (
			!(await evaluate(
				menu,
				`typeof chrome.tabs.createSplit === 'function' && typeof chrome.tabs.unsplit === 'function'`
			))
		) {
			expect(await evaluate(menu, `${splitButton}.disabled`)).toBe(true);
			await closePopup(menu);
			if (process.env.GITHUB_ACTIONS === 'true') {
				throw new Error('CI Chromium must support native split view.');
			}
			t.skip(true, 'This browser does not expose native split view.');
			return;
		}
		expect(
			await evaluate(menu, `document.querySelector('#sheet-side').value`)
		).toBe('right');
		await evaluate(menu, `setTimeout(() => ${splitButton}.click(), 0)`);
		const first = await until('puzzle on the left', layout);
		expect(first.left).toBe('puzzle');
		await until('split popup closing', async () => !(await popupTarget()));
		const reversed = await openPopup();
		await until('split command ready', () =>
			evaluate(reversed, `${splitButton}?.matches(':enabled')`)
		);
		await evaluate(
			reversed,
			`const side=document.querySelector('#sheet-side');side.value='left';side.dispatchEvent(new Event('change',{bubbles:true}))`
		);
		await until('new side saved', () =>
			evaluate(
				reversed,
				`${splitButton}.matches(':enabled') && side.value === 'left'`
			)
		);
		await evaluate(reversed, `setTimeout(() => ${splitButton}.click(), 0)`);
		await until('both tabs separate', () =>
			evaluate(
				worker,
				`Promise.all([${first.page}, ${first.sheet}].map(id => chrome.tabs.get(id))).then(tabs => tabs.every(t => !(t.splitViewId >= 0)))`
			)
		);
		await until(
			'unsplit popup closing',
			async () => !(await popupTarget())
		);
		const reopen = await openPopup();
		await until('split command ready again', () =>
			evaluate(reopen, `${splitButton}?.matches(':enabled')`)
		);
		await evaluate(reopen, `setTimeout(() => ${splitButton}.click(), 0)`);
		await until(
			'sheet on the left',
			async () => (await layout())?.left === 'sheet'
		);
		expect(await layout()).toEqual({ ...first, left: 'sheet' });
	}
);
