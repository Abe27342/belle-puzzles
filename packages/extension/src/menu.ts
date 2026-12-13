export const actions = {
	counterpart: 'Switch to counterpart',
	workspace: 'Go to Belle workspace',
	sheet: 'Go to standalone sheet',
	original: 'Go to original puzzle',
	'add-puzzle': 'Add this page as a puzzle',
	'add-round': 'Add this page as a round',
} as const;

export type Command = keyof typeof actions;

export interface View {
	status: string;
	enabled: string[];
	hunts: Array<{ key: string; name: string }>;
	selected: string | null;
	preferred: 'workspace' | 'sheet';
	otherWindows: boolean;
}

export type MenuRequest =
	| { type: 'inspect'; tabId: number }
	| { type: 'run'; command: Command; tabId: number }
	| {
			type: 'preferences';
			hunt?: string;
			preferred?: View['preferred'];
			otherWindows?: boolean;
	  };

export type MenuReply<T extends MenuRequest> =
	| { ok: false; error: string }
	| (T extends { type: 'inspect' } ? { ok: true; view: View } : { ok: true });
