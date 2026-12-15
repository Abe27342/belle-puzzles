import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type TestContext } from 'vitest';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { ProtocolMapping } from 'devtools-protocol/types/protocol-mapping';
import type { CompanionDirectory } from '../src/protocol';

// From the repo root, with Node 22+ and BELLE_CHROMIUM pointing to a
// Chrome for Testing/Edge executable supporting CDP Extensions.triggerAction:
// pnpm --filter @belle-puzzles/extension test:chromium
// Set BELLE_REFRESH_SCREENSHOT=1 for that run to replace store/navigation.png.
const refreshScreenshot = process.env.BELLE_REFRESH_SCREENSHOT === '1';
const testDist = fileURLToPath(new URL('./dist/', import.meta.url));
const prodDist = path.join(testDist, 'prod');
const devDist = path.join(testDist, 'dev');
const devId = 'hajldobljdmjcohgdkenjmjkobmlcfdf';
const localHunt = 'http://localhost:5174/hunt/g';
const hunt = 'https://belle-puzzles.com/hunt/g';
const workspace = `${hunt}/puzzle/p`;
const original = 'https://hunt.example/lantern-room';
const sheet = 'https://docs.google.com/spreadsheets/d/demo_lantern/edit';
const source = 'https://hunt.example/new-puzzle?part=2#clues';
const title = 'Clues <and> answers';
const busyError = 'Finish the open editor first.';
const directory: CompanionDirectory = {
	owner: 'alice',
	guildId: 'g',
	huntId: 'winter',
	name: 'North Coast Hunt',
	revision: 7,
	puzzles: [
		{
			id: 'p',
			name: 'The Lantern Room',
			url: original,
			sheetId: 'demo_lantern',
		},
	],
	rounds: [{ id: 'r', name: 'Opening', url: 'https://hunt.example/opening' }],
};

// Only the web documents are fixtures. The isolated-world script, toolbar
// gesture/activeTab grant, popup module and service worker come from Chromium.
const huntPage = `<!doctype html><title>Belle | ${directory.name}</title>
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
const fixtures = new Map([
	[localHunt, huntPage],
	[hunt, huntPage],
	[workspace, huntPage],
	[
		original,
		await readFile(
			new URL('../store/lantern-room.html', import.meta.url),
			'utf8'
		),
	],
	[sheet, '<!doctype html><title>Demo solving sheet</title>'],
	[
		source.split('#')[0],
		'<!doctype html><title>Clues &lt;and&gt; answers</title>',
	],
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
	const securityMessages: string[] = [];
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
		} else if (
			method === 'Log.entryAdded' &&
			params.entry.source === 'security'
		) {
			securityMessages.push(params.entry.text);
		} else if (method === 'Fetch.requestPaused') {
			// Network requests exclude the URL fragment.
			const page = fixtures.get(params.request.url);
			void sender(sessionId)('Fetch.fulfillRequest', {
				requestId: params.requestId,
				responseCode: page ? 200 : 404,
				responseHeaders: [
					{
						name: 'Content-Type',
						value: 'text/html; charset=utf-8',
					},
				],
				body: Buffer.from(page ?? '').toString('base64'),
			}).catch(() => {}); // The target may have closed.
		}
	};
	return { send: sender(), sender, securityMessages };
}

async function browser({ onTestFinished }: TestContext, coexist: boolean) {
	const executable = process.env.BELLE_CHROMIUM;
	if (!executable) {
		throw new Error('Set BELLE_CHROMIUM to the browser executable.');
	}
	const profile = path.join(
		testDist,
		`.smoke-profile-${crypto.randomUUID()}`
	);
	await mkdir(profile);
	const extensions = coexist ? `${prodDist},${devDist}` : prodDist;
	const child = spawn(
		executable,
		[
			'--headless=new',
			...(refreshScreenshot
				? [
						'--screen-info={1600x1200}',
						'--window-size=1280,900',
						'--force-device-scale-factor=1.25',
				  ]
				: []),
			'--disable-gpu',
			'--no-first-run',
			'--disable-background-networking',
			'--proxy-server=http://127.0.0.1:0',
			'--proxy-bypass-list=<-loopback>',
			'--host-resolver-rules=MAP * ~NOTFOUND',
			'--remote-debugging-port=0',
			'--enable-unsafe-extension-debugging',
			`--user-data-dir=${profile}`,
			`--load-extension=${extensions}`,
			`--disable-extensions-except=${extensions}`,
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
		child.once('exit', (code, signal) =>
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
			!(await Promise.race([exited, sleep(5000, null, { ref: false })]))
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
	}, 30_000);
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

async function setupBrowser(t: TestContext, coexist = false) {
	const { send, sender, securityMessages } = await browser(t, coexist);
	// Browser-wide: also intercept tabs opened by the worker (including Sheets).
	await send('Fetch.enable', {
		patterns: [{ urlPattern: 'https://*' }, { urlPattern: 'http://*' }],
	});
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
	const targets = async () => (await send('Target.getTargets')).targetInfos;
	const prodId = await until('unpacked Belle Puzzles extension', async () => {
		const { extensions } = await send('Extensions.getExtensions');
		return extensions.find(
			(extension) => extension.name === 'Belle Puzzles'
		)?.id;
	});
	const popupTarget = async (id = prodId) =>
		(await targets()).find(
			(info) => info.url === `chrome-extension://${id}/popup.html`
		);
	async function openPopup(url: string, id = prodId) {
		const page = (await targets()).find(
			(info) => info.type === 'page' && info.url === url
		);
		expect.assert(page, `missing fixture page: ${url}`);
		await send('Target.activateTarget', { targetId: page.targetId });
		const { targetInfos } = await send('Target.getTargets', {
			filter: [{ type: 'tab' }],
		});
		const sourceTab = targetInfos.find((info) => info.url === url);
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
		expect(
			await evaluate(
				remote,
				`chrome.permissions.contains({permissions:['tabs']})`
			),
			'Workflows must not rely on the optional tabs grant'
		).toBe(false);
		return remote;
	}
	async function closePopup(remote: SendCommand, id = prodId) {
		await evaluate(remote, 'setTimeout(() => window.close(), 0)');
		await until('popup closing', async () => !(await popupTarget(id)));
	}
	return {
		prodId,
		securityMessages,
		attach,
		targets,
		evaluate,
		openFixture,
		openPopup,
		closePopup,
		popupTarget,
	};
}

test('packages the expected identity, shortcuts, CSP and icons in both builds', async () => {
	for (const [dir, iconSource] of [
		[prodDist, '../../site/public/'],
		[devDist, '../dev-icons/'],
	]) {
		const manifest: chrome.runtime.ManifestV3 = JSON.parse(
			await readFile(path.join(dir, 'manifest.json'), 'utf8')
		);
		if (dir === prodDist) {
			expect(manifest).not.toHaveProperty('key');
		} else {
			expect(manifest.key).toEqual(expect.any(String));
		}
		expect(
			Object.fromEntries(
				Object.entries(manifest.commands ?? {}).flatMap(
					([name, command]) =>
						command.suggested_key
							? [[name, command.suggested_key]]
							: []
				)
			)
		).toEqual({
			counterpart: { default: 'Alt+Shift+J' },
			split: { default: 'Alt+Shift+L' },
			'add-puzzle': { default: 'Alt+Shift+P' },
			'add-round': { default: 'Alt+Shift+R' },
		});
		expect(manifest.content_security_policy?.extension_pages).toBe(
			"default-src 'self'"
		);
		const toolbar = manifest.action?.default_icon;
		expect.assert(toolbar && typeof toolbar === 'object');
		expect.assert(manifest.icons);
		for (const size of [16, 32]) {
			expect(toolbar[size]).toBe(`favicon-${size}x${size}.png`);
			expect(toolbar[size]).toBe(manifest.icons[size]);
		}
		const sizes = [16, 32, 48, 128, 192];
		expect(Object.keys(manifest.icons).map(Number)).toEqual(sizes);
		for (const size of sizes) {
			const file = manifest.icons[size];
			if (size === 48 || size === 128) {
				expect(file).toBe(`favicon-${size}x${size}.png`);
			}
			const png = await readFile(path.join(dir, file));
			expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
			expect(png.toString('ascii', 12, 16)).toBe('IHDR');
			expect([png.readUInt32BE(16), png.readUInt32BE(20)], file).toEqual([
				size,
				size,
			]);
			expect(png).toEqual(
				await readFile(new URL(iconSource + file, import.meta.url))
			);
		}
	}
});

test(
	'FAST buttons follow live browser theme changes without CSP violations',
	{ timeout: 60_000 },
	async (t) => {
		const { prodId, openFixture, evaluate, targets, securityMessages } =
			await setupBrowser(t);
		// Keep the packaged popup document open across DevTools media emulation.
		const { remote: menu } = await openFixture(
			`chrome-extension://${prodId}/popup.html`
		);
		// Log.enable replays entries from startup, including the focus-visible probe.
		await menu('Log.enable');
		await until('popup ready', () =>
			evaluate(menu, `!!document.querySelector('#connect')`)
		);
		const fills: string[] = [];
		for (const theme of ['light', 'dark']) {
			await menu('Emulation.setEmulatedMedia', {
				features: [{ name: 'prefers-color-scheme', value: theme }],
			});
			await until(`${theme} FAST tokens applied`, () =>
				evaluate(
					menu,
					`document.documentElement.dataset.theme === '${theme}'`
				)
			);
			// FAST batches token writes until the next rendering frame.
			const fill = await evaluate<string>(
				menu,
				`new Promise(resolve =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve(
					getComputedStyle(document.querySelector('fast-button')).getPropertyValue('--neutral-fill-rest').trim()
				))))`
			);
			expect(fill).not.toBe('');
			fills.push(fill);
		}
		expect(fills[0]).not.toBe(fills[1]);
		expect(securityMessages).toEqual([]);
		await evaluate(
			menu,
			`document.querySelector('main > fast-button').focus()`
		);
		expect(
			await evaluate(
				menu,
				`document.activeElement?.shadowRoot?.activeElement?.tagName`
			)
		).toBe('BUTTON');
		await menu('Input.dispatchKeyEvent', {
			type: 'keyDown',
			key: 'Enter',
			code: 'Enter',
			text: '\r',
			windowsVirtualKeyCode: 13,
		});
		await until('shortcut manager opened by keyboard', async () =>
			(
				await targets()
			).some(
				(t) =>
					t.type === 'page' &&
					/^(chrome|edge):\/\/extensions\/shortcuts$/.test(t.url)
			)
		);
	}
);

test(
	'only the DEV extension discovers a localhost hunt with both builds installed',
	{ timeout: 60_000 },
	async (t) => {
		const { evaluate, openFixture, openPopup, closePopup } =
			await setupBrowser(t, true);
		await openFixture(localHunt);
		await openFixture(source);
		const production = await openPopup(source);
		expect(
			await evaluate(
				production,
				'chrome.runtime.getManifest().host_permissions'
			)
		).toEqual(['https://belle-puzzles.com/*']);
		await until('production ignores the local hunt', () =>
			evaluate(
				production,
				`document.querySelector('#connect')?.href === 'https://belle-puzzles.com/servers' &&
				 !document.querySelector('[data-command]:enabled')`
			)
		);
		await closePopup(production);
		const dev = await openPopup(source, devId);
		expect(await evaluate(dev, 'chrome.runtime.getManifest().name')).toBe(
			'Belle Puzzles (DEV)'
		);
		await until('DEV connects to the local hunt', () =>
			evaluate(
				dev,
				`document.querySelector('#hunt')?.selectedOptions[0]?.textContent === ${JSON.stringify(
					directory.name
				)} &&
				document.querySelector('[data-command="add-puzzle"]').matches(':enabled')`
			)
		);
	}
);

test(
	'production Add hands off the active HTTPS page to the selected Belle hunt',
	{ timeout: 60_000 },
	async (t) => {
		const { evaluate, openFixture, openPopup, closePopup, popupTarget } =
			await setupBrowser(t);
		await openFixture(source);
		const belle = await openFixture(hunt);
		const popup = await openPopup(source);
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
			const changed = await openPopup(source);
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
	'production navigates between an original puzzle, its workspace and its sheet',
	{ timeout: 60_000 },
	async (t) => {
		const {
			openFixture,
			openPopup,
			popupTarget,
			targets,
			attach,
			evaluate,
		} = await setupBrowser(t);
		const puzzle = await openFixture(original);
		const partner = await openFixture(workspace);
		async function navigate(from: string, command: string) {
			const menu = await openPopup(from);
			const button = `document.querySelector('[data-command="${command}"]')`;
			await until(`enabled ${command} command`, () =>
				evaluate(menu, `${button}?.matches(':enabled')`)
			);
			if (command === 'workspace' && refreshScreenshot) {
				await captureListing(menu, puzzle.remote);
			}
			await evaluate(menu, `setTimeout(() => ${button}.click(), 0)`);
			await until(
				`${command} popup closing`,
				async () => !(await popupTarget())
			);
		}
		await navigate(original, 'workspace');
		await until('existing workspace focused', () =>
			evaluate(partner.remote, 'document.visibilityState === "visible"')
		);
		await navigate(workspace, 'original');
		await until('original puzzle focused again', () =>
			evaluate(puzzle.remote, 'document.visibilityState === "visible"')
		);
		await navigate(original, 'sheet');
		const opened = await until('standalone sheet opened', async () =>
			(
				await targets()
			).find((info) => info.type === 'page' && info.url === sheet)
		);
		const remote = await attach(opened.targetId);
		await until('synthetic sheet loaded in foreground', () =>
			evaluate(
				remote,
				`document.title === 'Demo solving sheet' && document.visibilityState === 'visible'`
			)
		);
	}
);

// CDP exposes the toolbar popup and its underlying tab as separate surfaces.
// Capture the real popup pixels; overlay them on the demo document only.
async function captureListing(menu: SendCommand, puzzle: SendCommand) {
	const {
		cssContentSize: { width },
	} = await menu('Page.getLayoutMetrics');
	const { data } = await menu('Page.captureScreenshot');
	await puzzle('Emulation.setDeviceMetricsOverride', {
		width: 1024,
		height: 640,
		deviceScaleFactor: 1.25,
		mobile: false,
	});
	const result = await puzzle('Runtime.evaluate', {
		expression: `(async () => {
			const image = new Image();
			image.src = 'data:image/png;base64,${data}';
			await image.decode();
			image.style.cssText = 'position:fixed;top:24px;right:24px;width:${width}px;box-shadow:0 6px 24px #172e3740;outline:1px solid #bec6c4;border-radius:6px;background:white';
			document.body.append(image);
		})()`,
		awaitPromise: true,
	});
	expect(result.exceptionDetails).toBeUndefined();
	const frame = await puzzle('Page.captureScreenshot');
	const png = Buffer.from(frame.data, 'base64');
	expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1280, 800]);
	await writeFile(new URL('../store/navigation.png', import.meta.url), png);
}

test(
	'production toggles native split and reapplies sheet side to the same two tabs',
	{ timeout: 60_000 },
	async (t) => {
		const {
			prodId,
			attach,
			targets,
			evaluate,
			openFixture,
			openPopup,
			closePopup,
			popupTarget,
		} = await setupBrowser(t);
		await openFixture(original);
		await openFixture(workspace);
		const menu = await openPopup(original);
		const workerTarget = (await targets()).find(
			(info) =>
				info.type === 'service_worker' &&
				info.url === `chrome-extension://${prodId}/worker.js`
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
					const page = tabs.find(t => t.url === ${JSON.stringify(original)});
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
		const reversed = await openPopup(original);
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
		const reopen = await openPopup(original);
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
