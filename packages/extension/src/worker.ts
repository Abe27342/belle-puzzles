import {
	commandLabels,
	isExtensionCommand,
	type ExtensionCommand,
} from './menu.js';
import {
	executeCommand,
	discardPendingCommand,
	getPopupView,
	handleHuntTabReady,
} from './controller.js';
import {
	parseBelleHuntUrl,
	isUsableTab,
	saveNavigationPreferences,
	type CompanionTab,
} from './hunts.js';
import { supportsSplitView } from './split.js';

// Keep two rapid shortcuts, and a new tab's ready event, in gesture order.
let tail = Promise.resolve();
/** Serialize gestures and ready signals in arrival order, even after an earlier command fails. */
function enqueueCommand<T>(action: () => Promise<T>) {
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
/** Shortcuts have no popup in which to report an error; expose the reason on the invoking tab's badge. */
async function updateCommandBadge(tabId: number, error?: unknown) {
	await chrome.action.setBadgeText({ tabId, text: error ? '!' : '' });
	await chrome.action.setTitle({
		tabId,
		title: error ? message(error) : 'Belle Puzzles',
	});
}
/** Queue a context-menu or keyboard command against the tab supplied with the browser gesture. */
function handleCommandGesture(command: ExtensionCommand, tab: CompanionTab) {
	void enqueueCommand(async () => {
		try {
			await executeCommand(command, tab);
			await updateCommandBadge(tab.id);
		} catch (error) {
			await updateCommandBadge(tab.id, error);
		}
	}).catch(console.error);
}
chrome.commands.onCommand.addListener((command, tab) => {
	if (isExtensionCommand(command) && tab && isUsableTab(tab)) {
		handleCommandGesture(command, tab);
	}
});
chrome.runtime.onInstalled.addListener(() => {
	void chrome.contextMenus
		.removeAll()
		.then(() => {
			// Chrome shows at most six top-level toolbar context-menu entries.
			const parentId = chrome.contextMenus.create({
				id: 'puzzle-commands',
				title: 'Belle Puzzles commands',
				contexts: ['page', 'action'],
			});
			for (const [id, title] of Object.entries(commandLabels)) {
				chrome.contextMenus.create({
					id,
					parentId,
					enabled: id !== 'split' || supportsSplitView(),
					title,
					contexts: ['page', 'action'],
					documentUrlPatterns: ['https://*/*', 'http://*/*'],
				});
			}
		})
		.catch(console.error);
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
	if (isExtensionCommand(info.menuItemId) && tab && isUsableTab(tab)) {
		handleCommandGesture(info.menuItemId, tab);
	}
});
chrome.tabs.onRemoved.addListener((id) => {
	void enqueueCommand(() => discardPendingCommand(id)).catch(console.error);
});
chrome.runtime.onMessage.addListener((request, sender, reply) => {
	if (sender.id !== chrome.runtime.id) {
		return;
	}
	const run = async () => {
		if (
			request?.type === 'ready' &&
			sender.tab &&
			isUsableTab(sender.tab) &&
			sender.frameId === 0 &&
			parseBelleHuntUrl(sender.tab.url)
		) {
			try {
				await handleHuntTabReady(sender.tab.id);
			} catch (error) {
				await updateCommandBadge(sender.tab.id, error);
				throw error;
			}
		} else if (sender.url !== chrome.runtime.getURL('popup.html')) {
			throw new Error('Expected the Belle Puzzles menu.');
		} else if (request.type === 'preferences') {
			await saveNavigationPreferences(request);
		} else {
			const tab = await chrome.tabs.get(request.tabId);
			if (!isUsableTab(tab)) {
				throw new Error('Tab no longer available.');
			}
			if (request.type === 'inspect') {
				return { ok: true, view: await getPopupView(tab) };
			}
			if (request.type !== 'run' || !isExtensionCommand(request.command)) {
				throw new Error('Unknown command.');
			}
			await executeCommand(request.command, tab);
			await updateCommandBadge(tab.id);
		}
		return { ok: true };
	};
	enqueueCommand(run).then(reply, (e) => reply({ ok: false, error: message(e) }));
	return true;
});
