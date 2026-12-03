// The manifest's public key fixes this ID across unpacked installations.
export const extensionId = 'jmlophbgjmfbhimachlkkmlimjdeihdo';

export type WorkspaceCommand =
	| 'status'
	| 'setHunt'
	| 'clearHunt'
	| 'source'
	| 'pair'
	| 'switch'
	| 'layout';
export interface WorkspaceMessage {
	type: WorkspaceCommand;
	url?: string;
}
export interface WorkspaceSuccess {
	ok: true;
	activeHunt?: string;
	canSplit?: boolean;
	switchShortcut?: string;
	sourceUrl?: string;
}
export type WorkspaceReply = WorkspaceSuccess | { ok: false; error: string };

export function isWorkspaceMessage(value: unknown): value is WorkspaceMessage {
	if (!value || typeof value !== 'object' || !('type' in value)) return false;
	switch (value.type) {
		case 'pair':
			return (
				!('url' in value) ||
				value.url === undefined ||
				typeof value.url === 'string'
			);
		case 'status':
		case 'setHunt':
		case 'clearHunt':
		case 'source':
		case 'switch':
		case 'layout':
			return true;
		default:
			return false;
	}
}
