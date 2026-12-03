import { handleAction, handleMessage, handleRemoval } from './controller.js';

// Serialize read/modify/write across all extension events, including mounts
// triggered by tabs.create before the originating action finishes saving.
let tail = Promise.resolve();
function run<T>(fn: () => Promise<T>) {
	const result = tail.then(fn);
	tail = result.then(
		() => {},
		() => {}
	); // Failure is reported by the caller, not the next event.
	return result;
}
chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
	run(() => handleMessage(msg, sender)).then(reply, (e) =>
		reply({ ok: false, error: e instanceof Error ? e.message : String(e) })
	);
	return true;
});
function activate(
	tab: chrome.tabs.Tab | undefined,
	command: 'switch' | 'layout' | 'toolbar'
) {
	run(async () => {
		const current =
			tab ??
			(
				await chrome.tabs.query({
					active: true,
					lastFocusedWindow: true,
				})
			)[0];
		const target = current ? { tabId: current.id } : {};
		try {
			await handleAction(current, command);
			await chrome.action.setBadgeText({ ...target, text: '' });
			await chrome.action.setTitle({
				...target,
				title: chrome.runtime.getManifest().action.default_title,
			});
		} catch (e) {
			const message = e instanceof Error ? e.message : String(e);
			console.warn('Belle action failed:', message);
			await chrome.action.setBadgeText({ ...target, text: '!' });
			await chrome.action.setTitle({
				...target,
				title: `Belle: ${message}`,
			});
		}
	}).catch(console.error);
}
chrome.action.onClicked.addListener((tab) => activate(tab, 'toolbar'));
chrome.commands.onCommand.addListener((command, tab) => {
	if (command === 'switch' || command === 'layout') activate(tab, command);
});
chrome.tabs.onRemoved.addListener((id) => {
	run(() => handleRemoval(id)).catch(console.error);
});
