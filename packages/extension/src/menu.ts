/** User-facing labels keyed by the stable Chrome command and context-menu IDs. */
export const commandLabels = {
	counterpart: 'Switch to counterpart',
	split: 'Toggle split view',
	workspace: 'Go to Belle workspace',
	sheet: 'Go to standalone sheet',
	original: 'Go to original puzzle',
	'add-puzzle': 'Add this page as a puzzle',
	'add-round': 'Add this page as a round',
} as const;

/** Command ID shared by the toolbar, keyboard shortcuts, and context menu. */
export type ExtensionCommand = keyof typeof commandLabels;

/** Narrow an incoming menu or shortcut ID to a command the worker supports. */
export function isExtensionCommand(value: unknown): value is ExtensionCommand {
	return typeof value === 'string' && Object.hasOwn(commandLabels, value);
}

/** Worker-computed commands, hunt choices, and settings for the tab that opened the popup. */
export interface PopupView {
	status: string;
	enabled: string[];
	hunts: Array<{ key: string; name: string }>;
	selected: string | null;
	preferred: 'workspace' | 'sheet';
	sheetSide: 'left' | 'right';
	otherWindows: boolean;
}

/** Read the commands and hunt choices for the tab that opened the popup. Inspection leaves tabs unchanged. */
interface InspectMenuRequest {
	type: 'inspect';
	tabId: number;
}

/**
 * Invoke a command from the tab that opened the popup. The worker checks the
 * current hunt and page again because either may have changed since inspection.
 * If the hunt needs to load, the worker acknowledges the command once it is
 * queued for the receiving hunt tab.
 */
interface RunMenuRequest {
	type: 'run';
	command: ExtensionCommand;
	tabId: number;
}

/**
 * Save the supplied navigation settings, preserving omitted values. To select a
 * hunt, send its key from the most recent view; the worker checks it is still open.
 */
export interface MenuPreferencesRequest {
	type: 'preferences';
	hunt?: string;
	preferred?: PopupView['preferred'];
	sheetSide?: PopupView['sheetSide'];
	otherWindows?: boolean;
}

/** Messages from the extension popup to its service worker. */
export type MenuRequest =
	| InspectMenuRequest
	| RunMenuRequest
	| MenuPreferencesRequest;

/**
 * Inspection returns a view. Runs and preference updates return an acknowledgement.
 * Any request can return an error for the popup to display.
 */
export type MenuReply<T extends MenuRequest> =
	| { ok: false; error: string }
	| (T extends { type: 'inspect' }
			? { ok: true; view: PopupView }
			: { ok: true });
