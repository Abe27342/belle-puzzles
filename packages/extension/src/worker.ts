import { actions, type Command } from './menu.js';
import {
	execute,
	forgetTab,
	inspect,
	isCommand,
	onReady,
	setPreferences,
} from './controller.js';
import { belleRoute, live, type LiveTab } from './hunts.js';

// Keep two rapid shortcuts, and a new tab's ready event, in gesture order.
let tail = Promise.resolve();
function ordered<T>(action: () => Promise<T>) {
	const result = tail.then(action);
	tail = result.then(
		() => {},
		() => {}
	);
	return result;
}
function message(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}
async function feedback(tabId: number, error?: unknown) {
	await chrome.action.setBadgeText({ tabId, text: error ? '!' : '' });
	await chrome.action.setTitle({
		tabId,
		title: error ? message(error) : 'Belle Puzzles',
	});
}
function gesture(command: Command, tab: LiveTab) {
	void ordered(async () => {
		try {
			await execute(command, tab);
			await feedback(tab.id);
		} catch (error) {
			await feedback(tab.id, error);
		}
	}).catch(console.error);
}
chrome.commands.onCommand.addListener((command, tab) => {
	if (isCommand(command) && tab && live(tab)) {
		gesture(command, tab);
	}
});
chrome.runtime.onInstalled.addListener(() => {
	void chrome.contextMenus
		.removeAll()
		.then(() => {
			for (const [id, title] of Object.entries(actions)) {
				chrome.contextMenus.create({
					id,
					title,
					contexts: ['page', 'action'],
					documentUrlPatterns: ['https://*/*', 'http://*/*'],
				});
			}
		})
		.catch(console.error);
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
	if (isCommand(info.menuItemId) && tab && live(tab)) {
		gesture(info.menuItemId, tab);
	}
});
chrome.tabs.onRemoved.addListener((id) => {
	void ordered(() => forgetTab(id)).catch(console.error);
});
chrome.runtime.onMessage.addListener((request, sender, reply) => {
	if (sender.id !== chrome.runtime.id) {
		return;
	}
	const run = async () => {
		if (
			request?.type === 'ready' &&
			sender.tab &&
			live(sender.tab) &&
			sender.frameId === 0 &&
			belleRoute(sender.tab.url)
		) {
			try {
				await onReady(sender.tab.id);
			} catch (error) {
				await feedback(sender.tab.id, error);
				throw error;
			}
		} else if (sender.url !== chrome.runtime.getURL('popup.html')) {
			throw new Error('Expected the Belle Puzzles menu.');
		} else if (request.type === 'preferences') {
			await setPreferences(request);
		} else {
			const tab = await chrome.tabs.get(request.tabId);
			if (!live(tab)) {
				throw new Error('Tab no longer available.');
			}
			if (request.type === 'inspect') {
				return { ok: true, view: await inspect(tab) };
			}
			if (request.type !== 'run' || !isCommand(request.command)) {
				throw new Error('Unknown command.');
			}
			await execute(request.command, tab);
			await feedback(tab.id);
		}
		return { ok: true };
	};
	ordered(run).then(reply, (e) => reply({ ok: false, error: message(e) }));
	return true;
});
