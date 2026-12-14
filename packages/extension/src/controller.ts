import {
	commandLabels,
	type ExtensionCommand,
	type PopupView,
} from './menu.js';
import {
	huntIdentityKey,
	huntOverviewUrl,
	sameHunt,
	type HuntIdentity,
} from './huntIdentity.js';
import {
	describePageCommands,
	getAssociatedUrl,
	normalizeHttpsUrl,
	matchesAssociatedUrl,
	type AssociationType,
} from './puzzleAssociations.js';
import type { CompanionDirectory } from './protocol.js';
import {
	createPuzzleSplit,
	canPairTabsInSplit,
	getSplitViewId,
	supportsSplitView,
} from './split.js';
import {
	parseBelleHuntUrl,
	selectHunt,
	focusTab,
	isUsableTab,
	prioritizeTabs,
	readHuntFromTab,
	discoverHuntTabs,
	loadNavigationPreferences,
	saveConnectedHuntSelection,
	isHuntRouteForGuild,
	type CompanionTab,
	type ConnectedHuntTab,
	type NavigationPreferences,
} from './hunts.js';

type CommandSourceTab = {
	id: number;
	windowId: number;
	url: string;
	title: string;
};
type HuntCommandRequest = {
	source: CommandSourceTab;
	command: ExtensionCommand;
	hunt: HuntIdentity;
};
type PendingHuntCommand = HuntCommandRequest & { expires: number };
const pendingCommandKey = (id: number) => `pending:${id}`;
const noHuntMessage =
	'Open a signed-in hunt on Belle, or choose a hunt in the extension menu.';
const huntNotReadyMessage =
	'The selected hunt is closed or still loading. A command will open it to check this page.';
const huntChangedMessage =
	'The active hunt or signed-in account has changed. Choose the new hunt in the menu.';
/** Freeze the invoking page's URL and title before opening or focusing another tab. */
function captureCommandSource(tab: CompanionTab): CommandSourceTab {
	if (!tab.url || (tab.pendingUrl && tab.pendingUrl !== tab.url)) {
		throw new Error(
			'Wait for the page to finish loading, then invoke the command on it.'
		);
	}
	return {
		id: tab.id,
		windowId: tab.windowId,
		url: tab.url,
		title: tab.title ?? '',
	};
}

/** Resolve the selected hunt and its newest available committed directory across connected tabs. */
async function loadNavigationContext(tab: CompanionTab) {
	const prefs = await loadNavigationPreferences();
	const { tabs, open } = await discoverHuntTabs();
	const { choices, selected } = selectHunt(tab, prefs.hunt, open);
	const candidates = selected
		? open.filter((h) => sameHunt(h.hunt, selected))
		: [];
	const directory = [...candidates].sort(
		(a, b) => b.directory.revision - a.directory.revision
	)[0]?.directory;
	return { prefs, tabs, open, choices, selected, candidates, directory };
}

/** Describe the current tab without opening a hunt; a cold selection is checked when a command runs. */
export async function getPopupView(tab: CompanionTab): Promise<PopupView> {
	const { selected, prefs, choices, directory, open } =
		await loadNavigationContext(tab);
	const page = !selected
		? { status: noHuntMessage, enabled: [] }
		: directory
		? describePageCommands(
				tab.url ?? '',
				selected,
				directory,
				prefs.preferred
		  )
		: open.some(
				(h) =>
					h.hunt.guildId === selected.guildId &&
					h.hunt.origin === selected.origin
		  )
		? { status: huntChangedMessage, enabled: [] }
		: {
				status: huntNotReadyMessage,
				enabled: normalizeHttpsUrl(tab.url ?? '')
					? Object.keys(commandLabels)
					: [],
		  };
	const enabled = page.enabled.filter((c) => c !== 'split');
	if (
		supportsSplitView() &&
		(getSplitViewId(tab) !== undefined || page.enabled.includes('split'))
	) {
		enabled.push('split');
	}
	return {
		status: page.status,
		enabled,
		hunts: [...choices].map(([key, h]) => ({ key, name: h.name })),
		selected: selected ? huntIdentityKey(selected) : null,
		preferred: prefs.preferred,
		sheetSide: prefs.sheetSide,
		otherWindows: prefs.otherWindows,
	};
}

/** Recheck the command against the directory, then hand off a draft or navigate to the puzzle's associated URL. */
async function runCommandWithDirectory(
	{ source, command, hunt }: HuntCommandRequest,
	context: ConnectedHuntTab,
	prefs: NavigationPreferences
) {
	const page = describePageCommands(
		source.url,
		hunt,
		context.directory,
		prefs.preferred
	);
	if (!page.enabled.includes(command)) {
		throw new Error(
			`${commandLabels[command]} is unavailable. ${page.status}`
		);
	}
	if (command === 'add-puzzle' || command === 'add-round') {
		const reply = await chrome.tabs.sendMessage(
			context.tab.id,
			{
				type: 'draft',
				owner: hunt.owner,
				guildId: hunt.guildId,
				huntId: hunt.huntId,
				draft: {
					createType: command === 'add-puzzle' ? 'puzzle' : 'round',
					name: source.title,
					url: source.url,
				},
			},
			{ frameId: 0 }
		);
		if (reply?.ok !== true) {
			throw new Error(reply?.error ?? 'Belle did not accept the draft.');
		}
		await focusTab(context.tab);
		return;
	}
	const associationType =
		command === 'counterpart' || command === 'split'
			? page.counterpart
			: command;
	if (!associationType || !page.match) {
		throw new Error(page.status);
	}
	const puzzle = page.match.puzzle;
	const associatedUrl = getAssociatedUrl(associationType, hunt, puzzle);
	if (!associatedUrl) {
		throw new Error('This puzzle has no such destination.');
	}
	const candidates = findMatchingTabs(
		source.windowId,
		command !== 'split' && prefs.otherWindows,
		associationType,
		hunt,
		puzzle
	);
	if (command === 'split') {
		/** A tab may move or navigate while we look for its counterpart. Recheck before pairing it. */
		const readExpectedSplitTab = async (
			id: number,
			expectedType: AssociationType
		) => {
			const tab = await chrome.tabs.get(id);
			if (
				!isUsableTab(tab) ||
				tab.windowId !== source.windowId ||
				!matchesAssociatedUrl(
					tab.pendingUrl ?? tab.url ?? '',
					expectedType,
					hunt,
					puzzle
				)
			) {
				throw new Error(
					'A tab moved or navigated. Invoke Split again on the intended page.'
				);
			}
			return tab;
		};
		let anchor = await readExpectedSplitTab(
			source.id,
			page.match.associationType
		);
		let peer: CompanionTab | undefined;
		for await (const candidate of candidates) {
			if (candidate.id === anchor.id) {
				continue;
			}
			peer = candidate;
			if (canPairTabsInSplit(anchor, candidate)) {
				break;
			}
		}
		[anchor, peer] = await Promise.all([
			readExpectedSplitTab(source.id, page.match.associationType),
			peer && readExpectedSplitTab(peer.id, associationType),
		]);
		const sourceOnLeft =
			(page.match.associationType === 'original') ===
			(prefs.sheetSide === 'right');
		await createPuzzleSplit(anchor, peer, associatedUrl, sourceOnLeft);
		return;
	}
	for await (const tab of candidates) {
		await focusTab(tab);
		return;
	}
	await chrome.tabs.create({
		windowId: source.windowId,
		url: associatedUrl,
		active: true,
	});
}

/** Yield matching tabs in reuse order, skipping stale candidates and workspaces connected to another hunt. */
async function* findMatchingTabs(
	windowId: number,
	otherWindows: boolean,
	associationType: AssociationType,
	hunt: HuntIdentity,
	puzzle: CompanionDirectory['puzzles'][number]
) {
	const visible = (
		await chrome.tabs.query(otherWindows ? {} : { windowId })
	).filter(isUsableTab);
	for (const candidate of prioritizeTabs(visible, windowId)) {
		if (
			!matchesAssociatedUrl(
				candidate.pendingUrl ?? candidate.url ?? '',
				associationType,
				hunt,
				puzzle
			)
		) {
			continue;
		}
		let tab: chrome.tabs.Tab;
		try {
			tab = await chrome.tabs.get(candidate.id);
		} catch (error) {
			if (
				error instanceof Error &&
				/No tab with id/i.test(error.message)
			) {
				continue;
			}
			throw error;
		}
		if (
			!isUsableTab(tab) ||
			(!otherWindows && tab.windowId !== windowId) ||
			!matchesAssociatedUrl(
				tab.pendingUrl ?? tab.url ?? '',
				associationType,
				hunt,
				puzzle
			)
		) {
			continue;
		}
		if (associationType === 'workspace') {
			const current = await readHuntFromTab(tab);
			// A repeated shortcut can arrive before the first workspace
			// finishes mounting. Its verified in-flight URL is sufficient to
			// focus it; never send it a draft before checking its scope.
			if (
				current
					? !sameHunt(current.hunt, hunt)
					: tab.status !== 'loading' && !tab.pendingUrl
			) {
				continue;
			}
		}
		yield tab;
	}
}

/**
 * Run a command against the invoking tab, queuing it for up to a minute if the hunt is not ready.
 * Separating the invoking tab's current split needs no hunt or puzzle association.
 */
export async function executeCommand(
	command: ExtensionCommand,
	tab: CompanionTab
) {
	if (command === 'split') {
		if (!supportsSplitView()) {
			throw new Error(
				'Native split view requires Chrome 155 or a compatible browser.'
			);
		}
		// A queued gesture may have changed the split. Only separate one the invoking tab still belongs to.
		const current = await chrome.tabs.get(tab.id);
		if (!isUsableTab(current) || current.windowId !== tab.windowId) {
			throw new Error('The tab moved. Invoke Toggle split view again.');
		}
		const existing = getSplitViewId(current);
		if (existing !== undefined) {
			await chrome.tabs.unsplit(existing);
			await focusTab(current);
			return;
		}
	}
	const source = captureCommandSource(tab);
	const {
		prefs,
		selected: hunt,
		candidates,
		tabs,
		open,
	} = await loadNavigationContext(tab);
	if (!hunt) {
		throw new Error(noHuntMessage);
	}
	const prioritizedTabs = prioritizeTabs(
		candidates.map((h) => h.tab),
		tab.windowId
	);
	const target = candidates.find((h) => h.tab.id === prioritizedTabs[0]?.id);
	if (target) {
		// Prefer the most recent committed directory for recognition. The form
		// still validates scope and editability in the actual receiving tab.
		const freshest = candidates.reduce((a, b) =>
			a.directory.revision >= b.directory.revision ? a : b
		);
		await runCommandWithDirectory(
			{ source, command, hunt },
			{ ...target, directory: freshest.directory },
			prefs
		);
		return;
	}
	if (
		open.some(
			(h) =>
				h.hunt.guildId === hunt.guildId && h.hunt.origin === hunt.origin
		)
	) {
		throw new Error(huntChangedMessage);
	}
	if (!normalizeHttpsUrl(source.url) || parseBelleHuntUrl(source.url)) {
		throw new Error(
			'Open a signed-in hunt or invoke this command from an HTTPS puzzle page.'
		);
	}
	const existing = prioritizeTabs(
		tabs.filter((t) => isHuntRouteForGuild(t.pendingUrl ?? t.url, hunt)),
		tab.windowId
	)[0];
	const receiver =
		existing ??
		(await chrome.tabs.create({
			windowId: tab.windowId,
			url: huntOverviewUrl(hunt),
			active: true,
		}));
	if (!isUsableTab(receiver)) {
		throw new Error('Could not open a Belle tab.');
	}
	const key = pendingCommandKey(receiver.id);
	const previous = (
		await chrome.storage.session.get<Record<string, PendingHuntCommand>>(
			key
		)
	)[key];
	if (previous && previous.expires > Date.now()) {
		throw new Error(
			'Another command is waiting for this hunt to load. Finish it first.'
		);
	}
	await chrome.storage.session.set({
		[key]: {
			source,
			command,
			hunt,
			expires: Date.now() + 60_000,
		} satisfies PendingHuntCommand,
	});
	await focusTab(receiver);
}

/** Handle the Belle bridge's ready signal. Consume a pending command once and verify the hunt before delivery. */
export async function handleHuntTabReady(id: number) {
	const key = pendingCommandKey(id);
	const pending = (
		await chrome.storage.session.get<Record<string, PendingHuntCommand>>(
			key
		)
	)[key];
	const prefs = await loadNavigationPreferences();
	if (!pending && prefs.hunt) {
		return;
	}
	const tab = await chrome.tabs.get(id);
	if (!isUsableTab(tab)) {
		return;
	}
	const current = await readHuntFromTab(tab);
	if (!current) {
		return;
	}
	if (!prefs.hunt) {
		await saveConnectedHuntSelection(current);
	}
	if (!pending) {
		return;
	}
	await chrome.storage.session.remove(key);
	if (pending.expires <= Date.now()) {
		throw new Error(
			'The command expired. Invoke it again from the source page.'
		);
	}
	if (!sameHunt(pending.hunt, current.hunt)) {
		throw new Error(
			'The hunt or account changed. The command was canceled.'
		);
	}
	await runCommandWithDirectory(pending, current, prefs);
}

/** Drop the waiting command when its receiver tab closes. */
export async function discardPendingCommand(id: number) {
	await chrome.storage.session.remove(pendingCommandKey(id));
}
