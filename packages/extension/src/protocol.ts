/**
 * Protocol between the Chrome companion and a top-level Belle hunt page.
 * The page emits `ready` so the worker can resume a command waiting for the
 * hunt to load. The extension's content script forwards requests from the
 * worker to the page and relays the page's result back to the worker.
 *
 * A `directory` request reads the committed puzzle and round metadata used to
 * match tabs. New companions request the `navigation` format; unversioned
 * requests retain the solve flag required by older companions.
 * A `draft` request adds a row to the open Add form for the same
 * type (puzzle or round), filling its initial blank row if possible. Otherwise
 * it opens a fresh form in place of the previous editor. A draft never submits an edit.
 *
 * @remarks
 * The content script and page run in separate JavaScript worlds but share the
 * document. Request and result events carry JSON strings in `CustomEvent.detail`.
 * The script listens for one result before dispatching the request; the page
 * must reply synchronously, before dispatch returns. `ready` carries no data
 * and can fire again when the page remounts.
 *
 * DOM events do not authenticate their sender. The page checks the draft's
 * owner, guild ID, and hunt ID against the current session so a delayed request
 * cannot open a form for a different account or hunt.
 *
 * @packageDocumentation
 */
export const companionRequestEvent = 'belle-companion-request-v1';
export const companionResultEvent = 'belle-companion-result-v1';
export const companionReadyEvent = 'belle-companion-ready-v1';

interface DirectoryNode {
	id: string;
	name: string;
	url: string;
}

interface Scope {
	owner: string;
	guildId: string;
	huntId: string;
}

export interface CompanionDirectory extends Scope {
	name: string;
	revision: number;
	puzzles: (DirectoryNode & { sheetId?: string })[];
	rounds: DirectoryNode[];
}

export interface CompanionDraft {
	createType: 'puzzle' | 'round';
	name: string;
	url: string;
}

export type CompanionRequest =
	| { type: 'directory'; format?: 'navigation' }
	| ({ type: 'draft'; draft: CompanionDraft } & Scope);

export type CompanionResult =
	| { ok: true; directory?: CompanionDirectory }
	| { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isId(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0;
}

function hasScope(value: Record<string, unknown>) {
	return isId(value.owner) && isId(value.guildId) && isId(value.huntId);
}

function isNode(value: unknown): value is DirectoryNode {
	return (
		isRecord(value) &&
		isId(value.id) &&
		typeof value.name === 'string' &&
		typeof value.url === 'string'
	);
}

export function isCompanionDirectory(
	value: unknown
): value is CompanionDirectory {
	return (
		isRecord(value) &&
		hasScope(value) &&
		typeof value.name === 'string' &&
		typeof value.revision === 'number' &&
		Number.isSafeInteger(value.revision) &&
		value.revision >= 0 &&
		Array.isArray(value.rounds) &&
		value.rounds.every(isNode) &&
		Array.isArray(value.puzzles) &&
		value.puzzles.every(
			(puzzle: unknown) =>
				isRecord(puzzle) &&
				isNode(puzzle) &&
				(puzzle.sheetId === undefined ||
					typeof puzzle.sheetId === 'string')
		)
	);
}

export function isSafeHttpsUrl(value: unknown): value is string {
	if (typeof value !== 'string') {
		return false;
	}
	try {
		const url = new URL(value);
		return url.protocol === 'https:' && !url.username && !url.password;
	} catch {
		return false;
	}
}

export function isCompanionDraft(value: unknown): value is CompanionDraft {
	return (
		isRecord(value) &&
		(value.createType === 'puzzle' || value.createType === 'round') &&
		typeof value.name === 'string' &&
		isSafeHttpsUrl(value.url)
	);
}

export function isCompanionRequest(value: unknown): value is CompanionRequest {
	return (
		isRecord(value) &&
		((value.type === 'directory' &&
			(value.format === undefined || value.format === 'navigation')) ||
			(value.type === 'draft' &&
				hasScope(value) &&
				isCompanionDraft(value.draft)))
	);
}

export function isCompanionResult(value: unknown): value is CompanionResult {
	return (
		isRecord(value) &&
		((value.ok === false && typeof value.error === 'string') ||
			(value.ok === true &&
				(value.directory === undefined ||
					isCompanionDirectory(value.directory))))
	);
}
