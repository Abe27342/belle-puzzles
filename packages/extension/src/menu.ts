/** User-facing labels keyed by the stable Chrome command and context-menu IDs. */
export const commandLabels = {
	counterpart: 'Switch to counterpart',
	workspace: 'Go to Belle workspace',
	sheet: 'Go to standalone sheet',
	original: 'Go to original puzzle',
	'add-puzzle': 'Add this page as a puzzle',
	'add-round': 'Add this page as a round',
} as const;

/** Command ID shared by the toolbar, keyboard shortcuts, and context menu. */
export type ExtensionCommand = keyof typeof commandLabels;

/** Worker-computed commands, hunt choices, and settings for the tab that opened the popup. */
export interface PopupView {
	status: string;
	enabled: string[];
	hunts: Array<{ key: string; name: string }>;
	selected: string | null;
	preferred: 'workspace' | 'sheet';
	otherWindows: boolean;
}

/** Messages from the extension popup to its worker, not messages sent over the Belle page bridge. */
export type MenuRequest =
	| { type: 'inspect'; tabId: number }
	| { type: 'run'; command: ExtensionCommand; tabId: number }
	| {
			type: 'preferences';
			hunt?: string;
			preferred?: PopupView['preferred'];
			otherWindows?: boolean;
	  };

/** Only inspection returns a view; command and preference changes return an acknowledgement or error. */
export type MenuReply<T extends MenuRequest> =
	| { ok: false; error: string }
	| (T extends { type: 'inspect' }
			? { ok: true; view: PopupView }
			: { ok: true });
