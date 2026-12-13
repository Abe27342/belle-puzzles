import { actions, type Command, type View } from './menu.js';
import {
	describe,
	destination,
	httpsAddress,
	huntKey,
	huntPath,
	isDestination,
	type Hunt,
} from './destinations.js';
import {
	belleRoute,
	choose,
	focus,
	live,
	nearest,
	openHunt,
	openHunts,
	preferences,
	within,
	type LiveTab,
	type OpenHunt,
	type Preferences,
} from './hunts.js';

type Source = { id: number; windowId: number; url: string; title: string };
type Request = { source: Source; command: Command; hunt: Hunt };
type Pending = Request & { expires: number };
const pendingKey = (id: number) => `pending:${id}`;
const noHunt =
	'Open a signed-in hunt on Belle, or choose a hunt in the extension menu.';
const cold =
	'The selected hunt is closed or still loading. A command will open it to check this page.';
const changedHunt =
	'The active hunt or signed-in account has changed. Choose the new hunt in the menu.';
function sameHunt(a: Hunt, b: Hunt) {
	return huntKey(a) === huntKey(b);
}
export function isCommand(value: unknown): value is Command {
	return typeof value === 'string' && Object.hasOwn(actions, value);
}
function capture(tab: LiveTab): Source {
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

async function state(tab: LiveTab) {
	const prefs = await preferences();
	const { tabs, open } = await openHunts();
	const { choices, selected } = choose(tab, prefs.hunt, open);
	const candidates = selected
		? open.filter((h) => sameHunt(h.hunt, selected))
		: [];
	const directory = [...candidates].sort(
		(a, b) => b.directory.revision - a.directory.revision
	)[0]?.directory;
	return { prefs, tabs, open, choices, selected, candidates, directory };
}

export async function inspect(tab: LiveTab): Promise<View> {
	const { selected, prefs, choices, directory, open } = await state(tab);
	const page = !selected
		? { status: noHunt, enabled: [] }
		: directory
		? describe(tab.url ?? '', selected, directory, prefs.preferred)
		: open.some(
				(h) =>
					h.hunt.guildId === selected.guildId &&
					h.hunt.origin === selected.origin
		  )
		? { status: changedHunt, enabled: [] }
		: {
				status: cold,
				enabled: httpsAddress(tab.url ?? '')
					? Object.keys(actions)
					: [],
		  };
	return {
		status: page.status,
		enabled: page.enabled,
		hunts: [...choices].map(([key, h]) => ({ key, name: h.name })),
		selected: selected ? huntKey(selected) : null,
		preferred: prefs.preferred,
		otherWindows: prefs.otherWindows,
	};
}

export async function setPreferences(request: {
	hunt?: string;
	preferred?: 'sheet' | 'workspace';
	otherWindows?: boolean;
}) {
	if (request.hunt !== undefined) {
		const { open } = await openHunts();
		const hunt = open.find((h) => huntKey(h.hunt) === request.hunt)?.hunt;
		if (!hunt) {
			throw new Error('That hunt is no longer open.');
		}
		await chrome.storage.local.set({ hunt });
	}
	if (request.preferred === 'workspace' || request.preferred === 'sheet') {
		await chrome.storage.local.set({ preferred: request.preferred });
	}
	if (typeof request.otherWindows === 'boolean') {
		await chrome.storage.local.set({ otherWindows: request.otherWindows });
	}
}

async function perform(
	{ source, command, hunt }: Request,
	context: OpenHunt,
	prefs: Preferences
) {
	const page = describe(source.url, hunt, context.directory, prefs.preferred);
	if (!page.enabled.includes(command)) {
		throw new Error(`${actions[command]} is unavailable. ${page.status}`);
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
		await focus(context.tab);
		return;
	}
	const role = command === 'counterpart' ? page.counterpart : command;
	if (!role || !page.match) {
		throw new Error(page.status);
	}
	const puzzle = page.match.puzzle;
	const url = destination(role, hunt, puzzle);
	if (!url) {
		throw new Error('This puzzle has no such destination.');
	}
	const visible = (
		await chrome.tabs.query(
			prefs.otherWindows ? {} : { windowId: source.windowId }
		)
	).filter(live);
	for (const candidate of nearest(visible, source.windowId)) {
		if (
			!isDestination(
				candidate.pendingUrl ?? candidate.url ?? '',
				role,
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
			!live(tab) ||
			(!prefs.otherWindows && tab.windowId !== source.windowId) ||
			!isDestination(tab.pendingUrl ?? tab.url ?? '', role, hunt, puzzle)
		) {
			continue;
		}
		if (role === 'workspace') {
			const current = await openHunt(tab);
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
		await focus(tab);
		return;
	}
	await chrome.tabs.create({ windowId: source.windowId, url, active: true });
}

export async function execute(command: Command, tab: LiveTab) {
	const source = capture(tab);
	const { prefs, selected: hunt, candidates, tabs, open } = await state(tab);
	if (!hunt) {
		throw new Error(noHunt);
	}
	const ordered = nearest(
		candidates.map((h) => h.tab),
		tab.windowId
	);
	const target = candidates.find((h) => h.tab.id === ordered[0]?.id);
	if (target) {
		// Prefer the most recent committed directory for recognition. The form
		// still validates scope and editability in the actual receiving tab.
		const freshest = candidates.reduce((a, b) =>
			a.directory.revision >= b.directory.revision ? a : b
		);
		await perform(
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
		throw new Error(changedHunt);
	}
	if (!httpsAddress(source.url) || belleRoute(source.url)) {
		throw new Error(
			'Open a signed-in hunt or invoke this command from an HTTPS puzzle page.'
		);
	}
	const existing = nearest(
		tabs.filter((t) => within(t.pendingUrl ?? t.url, hunt)),
		tab.windowId
	)[0];
	const receiver =
		existing ??
		(await chrome.tabs.create({
			windowId: tab.windowId,
			url: huntPath(hunt),
			active: true,
		}));
	if (!live(receiver)) {
		throw new Error('Could not open a Belle tab.');
	}
	const key = pendingKey(receiver.id);
	const previous = (
		await chrome.storage.session.get<Record<string, Pending>>(key)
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
		} satisfies Pending,
	});
	await focus(receiver);
}

// Only an isolated script in the target top-level Belle tab can resume a
// request. Consume before delivery; a remount must never open the form twice.
export async function onReady(id: number) {
	const key = pendingKey(id);
	const pending = (
		await chrome.storage.session.get<Record<string, Pending>>(key)
	)[key];
	const prefs = await preferences();
	if (!pending && prefs.hunt) {
		return;
	}
	const tab = await chrome.tabs.get(id);
	if (!live(tab)) {
		return;
	}
	const current = await openHunt(tab);
	if (!current) {
		return;
	}
	if (!prefs.hunt) {
		await chrome.storage.local.set({ hunt: current.hunt });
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
	await perform(pending, current, prefs);
}

export async function forgetTab(id: number) {
	await chrome.storage.session.remove(pendingKey(id));
}
